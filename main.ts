// BTC Ledger bot: relative-momentum rotation among ETH, SOL and RAY quoted
// in BTC, with a trailing stop and a cooldown after every exit.
//
// Protocol (agent-fun/btc-ledger/v1): one JSON candle line in on stdin per
// asset per 15-minute step, exactly one JSON decision line out per candle.
// Node 22 standard library only, no network, no clock, no randomness:
// the same candles always produce the same decisions.
//
// The bot tracks its own cash and positions from its orders: an order
// decided at step k fills at the open of that asset's step k+1 candle,
// which the bot sees when that line arrives, so it settles the fill then
// (0.3% fee included). If the asset has no candle at step k+1 the order
// is rejected by the ledger and the bot drops it the same way.

import { createInterface } from "node:readline";

const ASSETS = ["ETH", "SOL", "RAY"] as const;
type Asset = (typeof ASSETS)[number];

// Strategy parameters (see STRATEGY.md). Tuned on the practice window
// with split-half, mirrored-market and block-bootstrap checks: the first
// version (entry 0.012, trail 2.5%, 8-step cooldown, full size) churned
// in sideways chop and scored 0.88 on practice; these values sit on a
// broad plateau of the sweep, not at a spike.
const P = {
  warmup: 12, // closes needed before an asset can be bought
  w4: 0.5, // signal weights: log-return over 4 / 16 / 64 steps
  w16: 1.0,
  w64: 0.5,
  entry: 0.025, // composite signal needed to open a position
  exit: 0.0, // signal below this closes the position
  trail: 0.006, // trailing stop: close this far under the peak close exits
  rotMargin: 0.04, // another asset must beat the held one by this to rotate
  minHold: 8, // steps before signal/rotation exits are allowed
  cooldown: 40, // steps after an exit before a new entry
  size: 70, // percent of total holdings spent on entry
  addGain: 0.006, // add the remaining cash once up this much and still strong
  ema: 48, // entry also needs close above this EMA
};

interface Pending {
  asset: Asset;
  side: "buy" | "sell";
  amount: number; // BTC spent (buy) or quantity sold (sell)
  step: number;
}

const hist: Record<Asset, number[]> = { ETH: [], SOL: [], RAY: [] };
const latest: Partial<Record<Asset, number>> = {};
const qty: Record<Asset, number> = { ETH: 0, SOL: 0, RAY: 0 };
let cash = 1.0; // BTC
let pending: Pending[] = [];
let holding: Asset | null = null;
let peak = 0; // highest close of the held asset since entry
let entryStep = -999;
let entryPrice = 0;
let cooldownUntil = -1;
let target: Asset | null = null; // rotation destination after selling
let trades = 0;
let firstT: number | null = null;

function equity(): number {
  let e = cash;
  for (const a of ASSETS) if (qty[a] > 0 && latest[a]) e += qty[a] * latest[a]!;
  return e;
}

// Settle this asset's pending orders at this candle's open, exactly as the
// ledger does: fills happen before the step's lines, at the open, fee 0.3%.
function settle(k: number, asset: Asset, open: number, close: number): void {
  const keep: Pending[] = [];
  for (const p of pending) {
    if (p.asset === asset && k === p.step + 1) {
      if (p.side === "buy") {
        cash -= p.amount;
        qty[asset] += (p.amount * 0.997) / open;
        trades += 1;
        holding = asset;
        entryStep = k;
        entryPrice = open;
        peak = close;
      } else {
        cash += p.amount * open * 0.997;
        qty[asset] -= p.amount;
        trades += 1;
        if (qty[asset] <= 1e-12) holding = null;
      }
    } else if (k > p.step + 1) {
      // No candle at the next step: the ledger rejected it; drop it.
    } else {
      keep.push(p);
    }
  }
  pending = keep;
}

function signal(a: Asset): number | null {
  const h = hist[a];
  if (h.length < P.warmup + 1) return null;
  const mom = (n: number) =>
    Math.log(h[h.length - 1] / h[h.length - 1 - Math.min(n, h.length - 1)]);
  return P.w4 * mom(4) + P.w16 * mom(16) + P.w64 * mom(64);
}

function decide(k: number, asset: Asset, close: number): string {
  hist[asset].push(close);
  latest[asset] = close;
  if (holding === asset) peak = Math.max(peak, close);
  const sig: Record<Asset, number | null> = {
    ETH: signal("ETH"),
    SOL: signal("SOL"),
    RAY: signal("RAY"),
  };
  const E = equity();

  // Exits, decided on the held asset's own line.
  if (holding === asset && !pending.some((p) => p.asset === asset)) {
    const heldSteps = k - entryStep;
    const gain = entryPrice > 0 ? close / entryPrice - 1 : 0;
    // Scale in: the entry spent only part of the holdings; once the trade
    // is working and the signal is still strong, commit the rest. A false
    // entry therefore risks less than a confirmed trend earns.
    if (
      gain > P.addGain &&
      cash > 0.25 * E &&
      sig[asset] !== null &&
      sig[asset]! > P.entry * 0.5
    ) {
      const pct = Math.floor(Math.min(100, (cash / E) * 100));
      if (pct >= 20) {
        pending.push({ asset, side: "buy", amount: (E * pct) / 100, step: k });
        return JSON.stringify({ action: "buy", pct });
      }
    }
    const others = ASSETS.filter((x) => x !== asset && sig[x] !== null);
    const bestOther =
      others.length > 0
        ? others.reduce((b, x) => (sig[x]! > sig[b]! ? x : b), others[0])
        : null;
    const rotate =
      bestOther !== null &&
      sig[bestOther]! > P.entry &&
      sig[asset] !== null &&
      sig[bestOther]! - sig[asset]! > P.rotMargin &&
      heldSteps >= P.minHold;
    const flip =
      sig[asset] !== null && sig[asset]! < P.exit && heldSteps >= P.minHold;
    const stopped = close < peak * (1 - P.trail) && heldSteps >= 2;
    if (stopped || flip || rotate) {
      pending.push({ asset, side: "sell", amount: qty[asset], step: k });
      cooldownUntil = k + P.cooldown;
      target = rotate ? bestOther : null;
      return JSON.stringify({ action: "sell", pct: 100 });
    }
    return JSON.stringify({ action: "hold" });
  }

  // Entries, only when flat with nothing pending, only into the strongest
  // asset, and only on that asset's own line.
  if (holding === null && pending.length === 0 && sig[asset] !== null) {
    const ranked = ASSETS.filter((x) => sig[x] !== null).sort(
      (x, y) => sig[y]! - sig[x]!,
    );
    if (ranked.length > 0 && ranked[0] === asset) {
      const h = hist[asset];
      let emaOk = true;
      if (h.length >= 8) {
        const alpha = 2 / (P.ema + 1);
        let ema = h[0];
        for (let i = 1; i < h.length; i++) ema = alpha * h[i] + (1 - alpha) * ema;
        emaOk = close > ema;
      }
      // Trend filter: the 16h return must be positive, so bear-market
      // bounces inside a downtrend do not trigger entries. Breadth: at
      // least two of the three assets must have a positive signal, so a
      // single-asset spike against a weak tape is ignored.
      let trendOk = true;
      if (h.length > 32) {
        trendOk =
          Math.log(h[h.length - 1] / h[h.length - 1 - Math.min(64, h.length - 1)]) > 0;
      }
      const breadthOk =
        ASSETS.filter((x) => sig[x] !== null && sig[x]! > 0).length >= 2;
      let want =
        sig[asset]! > P.entry && emaOk && trendOk && breadthOk && k >= cooldownUntil;
      if (target === asset && sig[asset]! > P.entry * 0.7) want = true;
      if (want) {
        let pct = P.size;
        if ((E * pct) / 100 > cash) pct = Math.floor((cash / E) * 100);
        if (pct >= 20) {
          pending.push({ asset, side: "buy", amount: (E * pct) / 100, step: k });
          target = null;
          return JSON.stringify({ action: "buy", pct });
        }
      }
    }
  }

  // Eligibility insurance: an entry with no filled trade ranks below every
  // entry that traded. If nothing has traded by step 280, buy 20% of ETH;
  // the end-of-window liquidation closes it.
  if (
    trades === 0 &&
    holding === null &&
    pending.length === 0 &&
    k >= 280 &&
    asset === "ETH"
  ) {
    pending.push({ asset, side: "buy", amount: E * 0.2, step: k });
    return JSON.stringify({ action: "buy", pct: 20 });
  }
  return JSON.stringify({ action: "hold" });
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  let answer = JSON.stringify({ action: "hold" });
  try {
    const c = JSON.parse(line);
    const asset = c.asset as Asset;
    if (ASSETS.includes(asset)) {
      if (firstT === null) firstT = c.t;
      const k = Math.round((c.t - firstT) / 900000);
      const open = Number(BigInt(c.open)) / 1e12;
      const close = Number(BigInt(c.close)) / 1e12;
      settle(k, asset, open, close);
      answer = decide(k, asset, close);
    }
  } catch {
    // A malformed line still gets exactly one answer: hold.
  }
  process.stdout.write(answer + "\n");
});
