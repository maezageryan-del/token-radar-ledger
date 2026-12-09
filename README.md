# Launch Ledger

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/maezageryan-del/token-radar-ledger/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/maezageryan-del/token-radar-ledger/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

An evidence-first pre-token radar. For every pre-token protocol in the snapshot it estimates
**what a launch could be worth**, **how likely a token looks from peer history**, and **whether
farming it pays after fees and carry** — and it puts every model term on trial out of sample
before letting it move a number. Terms that fail the trial, including shuffled-growth placebos,
are rejected in public on the dashboard.

## Run

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node 22+, standard library only, no network. Deterministic: the same snapshot produces a
byte-identical `board.json`. Output: `board.json`, an offline `dashboard/` (open
`dashboard/index.html` straight from disk), `screenshots/`, and `dossier.json`.

## Methodology

**Classification.** Pre-token means no gecko id and no symbol. Bridges, liquid staking,
exchange products and versioned/wrapped names are set aside before ranking — their TVL belongs
to a parent product or someone else's token. The remaining pre-token protocols are ranked and
badged watchlist / off-list (above the $50m floor) / early. Every one of the 758 snapshot
protocols lands in exactly one accounting bucket on the dashboard: 198 ranked, 416 live-token,
144 set aside.

**Value if it launches.** Huber ridge regression of log10(market cap) on a size curve
(log10 TVL, centred at $100m) plus shrunk category effects, chain count and a size bend,
fitted at runtime on the 94 live-token protocols with a usable cap (bridges, liquid staking
and exchanges excluded). Huber weights stop a few moonshot cap/TVL ratios from bending the
curve; the category penalty shrinks thin categories toward ×1.

**Token odds.** Logistic ridge on 518 dated peers (327 with a token recorded): no-token age
with a bend, size, 7d growth, the token share of the protocol's category and of its best
chain (both shrunk toward the base rate and computed on the training fold only during
trials), and a parent/versioned-name flag. This is a peer-record rate — the share of
comparable listed protocols that have a token — not a promise of a launch.
Implied value = value if it launches × token odds; the board ranks by implied value.

**Validation courts.** Three courts run in the browser and render on the cover. Value terms
are kept only if fold RMSE falls on both hash folds without worsening the walk-forward;
odds terms only if Brier falls on both folds. Both courts include a shuffled-growth placebo.
A range court reports leave-one-out band multipliers and coverage. Rank ranges come from
120 seeded bootstrap refits of both models. The dashboard also refits both models in the
browser from `data.js` and checks its total against the board.

**Farm economics.** Default plan: $10,000 deposit, farmers collectively receive 7.5% of
implied value split by TVL share (floored at $50m), 12 weeks, 4% annual carry, 15
transactions at cheapest-chain gas, 2.75 hands-on hours. *Farm now* clears fees and carry,
*Marginal* clears fees only, *Skip* clears neither. Each protocol gets a sensitivity matrix,
a break-even drop share, an exit trigger, nearest priced peers with leave-one-out misses,
and an 8-step category-aware farm plan. Dashboard controls recompute verdicts live.

## How to read this board

Each rank range is the P10–P90 span across 120 seeded bootstrap refits of both models — a wide range means the ordering is fragile, not that the value is precise. The implied-value band applies leave-one-out miss multipliers, so it reflects how far the models actually missed on held-out peers. At the default plan ($10,000, 12 weeks), *Farm now* clears fees and carry, *Marginal* clears fees only, and *Skip* clears neither. Move the dashboard controls — deposit, drop share, weeks, carry, gas — and every verdict re-prices live, so check a protocol at your own plan before acting on its default badge.

## Measured validation (snapshot 2026-11-14)

- 198 ranked (40 watchlist, 20 off-list, 138 early); 94 priced comps; 518 peers.
- Value model: walk-forward median miss ×2.45, fold misses ×2.81/×3.61, leave-one-out
  median miss ×3.47; 46% of held-out caps within ×3. Growth and age were
  rejected; category, chain count and the size bend were kept.
- Token odds: fold Brier 0.162 / 0.172, AUC 0.840 / 0.803; walk-forward Brier 0.232.
  Shuffled-growth placebos in both courts move the scores by noise only (≤0.002 Brier).
- Board: total implied about $898m; verdicts at the default plan: 15 Farm now,
  157 Marginal, 26 Skip. The greedy $50k basket expects about $118 net after carry for
  13.75 hands-on hours — small, and reported as such.
- Verified locally: two runs produce byte-identical `board.json` and `dossier.json`;
  a foreign-cwd run with only `MAKEFUN_INPUT_DIR`/`MAKEFUN_OUTPUT_DIR` set exits 0;
  the browser refit of both models reproduces the board total.

## Limitations

Peer-record odds are not a launch promise. One snapshot cannot see points programmes, team
intent or tokenomics. Launch values miss by roughly 2.5–3.5× at the median out of sample,
so implied values are an ordering tool with wide bands, not prices. Farm maths assumes a
drop share and TVL-share split real programmes may not follow, and gas is a per-chain
estimate. Nothing here is financial advice.

---

Entered on [make.fun](https://make.fun/bounty/token-radar-01) for the token-radar-01 bounty.
