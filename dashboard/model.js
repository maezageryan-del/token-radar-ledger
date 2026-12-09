// Launch Ledger model — shared by main.ts (Node) and the dashboard (browser).
// Implied value = value if it launches x token odds. Both models are fitted at
// runtime from the snapshot itself; no protocol name is hardcoded anywhere.
// Value: Huber ridge of log10(market cap) on a size curve + shrunk category
// effects + chain count, fitted on live-token protocols with a usable cap.
// Odds: logistic ridge on dated peers — no-token age (with a bend), size, 7d
// growth, the token share of its category and of its best chain (both shrunk
// toward the base rate), and a parent/versioned-name flag.
// Every term was put on trial out of sample (two hash folds + walk-forward by
// listing date) before it was allowed to move a number; the courts on the
// dashboard re-run those trials live from the same data.
const LaunchModel = (() => {
const EXCLUDED = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking',
  'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const GAS = { Ethereum: 3.0, Solana: 0.25, Monad: 0.2, Base: 0.4, Arbitrum: 0.4,
  Optimism: 0.4, Polygon: 0.3, Binance: 0.3, Tron: 0.3, Avalanche: 0.5, Ink: 0.4,
  Katana: 0.4, Unichain: 0.4, Corn: 0.4, Arc: 0.4, Flare: 0.5, Ripple: 0.3, Sui: 0.3,
  Bittensor: 0.5, Algorand: 0.3, Mantle: 0.4, Plasma: 0.4, Hyperliquid: 0.5, Berachain: 0.4 };

const hasToken = (p) => Boolean(p.gecko || p.symbol);
const versioned = (name) => /\s(v\d+|\d+\.\d+)$/i.test(name);
const wrappedName = (name) => /\b(wrapped|staked|staking)\b/i.test(name);
function setAsideReason(p) {
  if (p.category === 'Bridge' || p.category === 'Canonical Bridge') return 'bridge';
  if (p.category === 'Liquid Staking' || p.category === 'Liquid Restaking' ||
      p.category === 'Restaked BTC') return 'liquid staking';
  if (p.category === 'CEX') return 'exchange';
  if (versioned(p.name) || wrappedName(p.name)) return 'versioned/wrapped';
  if (EXCHANGES.some((e) => p.name.startsWith(e))) return 'exchange';
  return null;
}
function ageDays(p, asOf) {
  if (!p.listed) return null;
  return Math.round((Date.parse(asOf) - Date.parse(p.listed)) / 86400000);
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const sigmoid = (z) => 1 / (1 + Math.exp(-clamp(z, -30, 30)));

// Deterministic fold: first 8 hex of sha256(slug) parity is overkill in the
// browser; a stable FNV hash gives the same two-fold trial everywhere.
function foldOf(slug) {
  let h = 2166136261;
  for (let i = 0; i < slug.length; i++) { h ^= slug.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 2;
}
function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function solve(A, b) {
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    const d = M[c][c] || 1e-12;
    for (let j = c; j <= n; j++) M[c][j] /= d;
    for (let r = 0; r < n; r++) {
      if (r !== c && M[r][c]) { const f = M[r][c];
        for (let j = c; j <= n; j++) M[r][j] -= f * M[c][j]; }
    }
  }
  return M.map((row) => row[n]);
}
function ridge(X, y, lam, pen, w) {
  const n = X[0].length, A = Array.from({ length: n }, () => new Array(n).fill(0)), b = new Array(n).fill(0);
  X.forEach((row, i) => { const wi = w ? w[i] : 1;
    for (let a = 0; a < n; a++) { b[a] += wi * row[a] * y[i];
      for (let c = 0; c < n; c++) A[a][c] += wi * row[a] * row[c]; } });
  for (let a = 0; a < n; a++) A[a][a] += lam * pen[a];
  return solve(A, b);
}
function huberRidge(X, y, lam, pen) {
  let beta = ridge(X, y, lam, pen);
  for (let it = 0; it < 8; it++) {
    const w = X.map((row, i) => {
      const r = y[i] - row.reduce((s, v, j) => s + v * beta[j], 0);
      return Math.abs(r) <= 0.5 ? 1 : 0.5 / Math.abs(r);
    });
    beta = ridge(X, y, lam, pen, w);
  }
  return beta;
}
function logistic(X, y, lam, pen) {
  const n = X[0].length; let beta = new Array(n).fill(0);
  for (let it = 0; it < 60; it++) {
    const g = new Array(n).fill(0), H = Array.from({ length: n }, () => new Array(n).fill(0));
    X.forEach((row, i) => {
      const pr = sigmoid(row.reduce((s, v, j) => s + v * beta[j], 0));
      const w = Math.max(pr * (1 - pr), 1e-6);
      for (let a = 0; a < n; a++) { g[a] += row[a] * (y[i] - pr);
        for (let c = 0; c < n; c++) H[a][c] += w * row[a] * row[c]; }
    });
    for (let a = 0; a < n; a++) { g[a] -= lam * pen[a] * beta[a]; H[a][a] += lam * pen[a] + 1e-8; }
    const step = solve(H, g);
    beta = beta.map((v, j) => v + step[j]);
    if (Math.max(...step.map(Math.abs)) < 1e-7) break;
  }
  return beta;
}

// ---- classification -------------------------------------------------------
function classify(snapshot) {
  const watch = new Set(snapshot.watchlist);
  const buckets = { watchlist: [], offList: [], early: [], pricedComp: [],
    liveNoCap: [], bridge: [], 'liquid staking': [], exchange: [], 'versioned/wrapped': [] };
  for (const p of snapshot.protocols) {
    const reason = setAsideReason(p);
    if (hasToken(p)) {
      if ((p.mcap || 0) > 0 && !EXCLUDED.has(p.category) && p.tvl > 0) buckets.pricedComp.push(p);
      else buckets.liveNoCap.push(p);
    } else if (reason) buckets[reason].push(p);
    else if (watch.has(p.slug)) buckets.watchlist.push(p);
    else if (p.tvl >= snapshot.floor) buckets.offList.push(p);
    else buckets.early.push(p);
  }
  const ranked = [...buckets.watchlist, ...buckets.offList, ...buckets.early]
    .filter((p) => p.tvl > 0);
  const peers = snapshot.protocols.filter((p) => p.listed &&
    (hasToken(p) || (!setAsideReason(p) && p.tvl > 0)));
  return { buckets, ranked, comps: buckets.pricedComp, peers, watch };
}

// ---- value model ----------------------------------------------------------
function valueDesign(comps, mode) {
  const cats = [...new Set(comps.map((p) => p.category || 'None'))].sort();
  const feats = (p) => {
    const x = [1, Math.log10(Math.max(p.tvl, 1)) - 8], pen = [0, 0.01];
    if (mode.includes('cat')) for (const c of cats) {
      x.push((p.category || 'None') === c ? 1 : 0); pen.push(4); }
    if (mode.includes('chains')) { x.push(Math.log10(Math.max(p.chains.length, 1))); pen.push(1); }
    if (mode.includes('growth')) { x.push(clamp((p.change7d || 0) / 100, -0.5, 0.5)); pen.push(1); }
    if (mode.includes('age')) { x.push(Math.log10((p._age ?? 365) + 30) - 2.5); pen.push(1); }
    if (mode.includes('bend')) { const d = Math.log10(Math.max(p.tvl, 1)) - 8; x.push(d * d); pen.push(1); }
    if (mode.includes('placebo')) { x.push(p._placebo || 0); pen.push(1); }
    return { x, pen };
  };
  return { cats, feats };
}
function fitValue(comps, mode = ['cat', 'chains', 'bend'], lam = 10) {
  const { cats, feats } = valueDesign(comps, mode);
  const X = comps.map((p) => feats(p).x), pen = feats(comps[0]).pen;
  const beta = huberRidge(X, comps.map((p) => Math.log10(p.mcap)), lam, pen);
  const predict = (p) => Math.pow(10, feats(p).x.reduce((s, v, j) => s + v * beta[j], 0));
  return { beta, cats, mode, predict,
    intercept: beta[0], slope: beta[1],
    catFactor: (cat) => { const i = cats.indexOf(cat || 'None');
      return mode.includes('cat') && i >= 0 ? Math.pow(10, beta[2 + i]) : 1; },
    chainFactor: (p) => mode.includes('chains')
      ? Math.pow(10, beta[2 + (mode.includes('cat') ? cats.length : 0)] *
          Math.log10(Math.max(p.chains.length, 1))) : 1 };
}

// ---- odds model -----------------------------------------------------------
function tokenShares(train) {
  const base = train.filter(hasToken).length / train.length;
  const agg = (keyOf) => {
    const m = new Map();
    for (const p of train) for (const k of keyOf(p)) {
      const v = m.get(k) || [0, 0]; v[0] += hasToken(p) ? 1 : 0; v[1]++; m.set(k, v); }
    const out = new Map();
    for (const [k, v] of m) out.set(k, (v[0] + 8 * base) / (v[1] + 8));
    return out;
  };
  return { base, cat: agg((p) => [p.category || 'None']), chain: agg((p) => p.chains) };
}
function oddsDesign(shares, mode) {
  const feats = (p) => {
    const age = p._age ?? 365, la = Math.log10(age + 30) - 2.5;
    const x = [1], pen = [0];
    if (mode.includes('age')) { x.push(la); pen.push(0.1); }
    if (mode.includes('agebend')) { x.push(la * la); pen.push(0.5); }
    if (mode.includes('size')) { x.push(Math.log10(Math.max(p.tvl, 1)) - 7.5); pen.push(0.1); }
    if (mode.includes('growth')) { x.push(clamp((p.change7d || 0) / 100, -0.5, 0.5) * 2); pen.push(0.5); }
    if (mode.includes('catshare')) {
      x.push((shares.cat.get(p.category || 'None') ?? shares.base) * 2 - 1); pen.push(0.5); }
    if (mode.includes('chainshare')) {
      const vals = p.chains.map((c) => shares.chain.get(c) ?? shares.base);
      x.push((vals.length ? Math.max(...vals) : shares.base) * 2 - 1); pen.push(0.5); }
    if (mode.includes('parent')) {
      x.push(versioned(p.name) || wrappedName(p.name) ? 1 : 0); pen.push(0.5); }
    if (mode.includes('chains')) { x.push(Math.log10(Math.max(p.chains.length, 1))); pen.push(0.5); }
    if (mode.includes('placebo')) { x.push(p._placebo || 0); pen.push(0.5); }
    return { x, pen };
  };
  return feats;
}
const ODDS_MODE = ['age', 'agebend', 'size', 'growth', 'catshare', 'chainshare', 'parent'];
function fitOdds(peers, mode = ODDS_MODE, lam = 2) {
  const shares = tokenShares(peers), feats = oddsDesign(shares, mode);
  const X = peers.map((p) => feats(p).x), pen = feats(peers[0]).pen;
  const beta = logistic(X, peers.map((p) => (hasToken(p) ? 1 : 0)), lam, pen);
  const predict = (p) => sigmoid(feats(p).x.reduce((s, v, j) => s + v * beta[j], 0));
  return { beta, shares, mode, predict };
}

// ---- validation courts ----------------------------------------------------
const median = (a) => { const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : 0; };
function auc(pairs) {
  const pos = pairs.filter((q) => q[1]).map((q) => q[0]);
  const neg = pairs.filter((q) => !q[1]).map((q) => q[0]);
  if (!pos.length || !neg.length) return 0.5;
  let w = 0; for (const a of pos) for (const b of neg) w += a > b ? 1 : a === b ? 0.5 : 0;
  return w / (pos.length * neg.length);
}
function valueCourt(comps) {
  const trials = [
    ['Flat multiple (size only)', []], ['+ category (shrunk)', ['cat']],
    ['+ chain count', ['cat', 'chains']], ['+ size bend', ['cat', 'chains', 'bend']],
    ['+ 7d growth', ['cat', 'chains', 'bend', 'growth']],
    ['+ no-token age', ['cat', 'chains', 'bend', 'age']],
    ['Placebo: shuffled growth', ['cat', 'chains', 'bend', 'placebo']]];
  const dated = comps.filter((p) => p.listed).sort((a, b) => a.listed < b.listed ? -1 : 1);
  const cut = dated[Math.floor(dated.length / 2)].listed;
  return trials.map(([label, mode]) => {
    const folds = [0, 1].map((f) => {
      const tr = comps.filter((p) => foldOf(p.slug) !== f);
      const te = comps.filter((p) => foldOf(p.slug) === f);
      const m = fitValue(tr, mode);
      const errs = te.map((p) => Math.log10(m.predict(p)) - Math.log10(p.mcap));
      return { rmse: Math.sqrt(errs.reduce((s, e) => s + e * e, 0) / errs.length),
        miss: median(errs.map((e) => Math.pow(10, Math.abs(e)))) };
    });
    const tr = dated.filter((p) => p.listed < cut), te = dated.filter((p) => p.listed >= cut);
    const m = fitValue(tr, mode);
    const wf = median(te.map((p) => Math.pow(10,
      Math.abs(Math.log10(m.predict(p)) - Math.log10(p.mcap)))));
    return { label, mode, folds, wf };
  });
}
function oddsCourt(peers) {
  const trials = [
    ['Base rate', []], ['+ no-token age', ['age']], ['+ age bend', ['age', 'agebend']],
    ['+ size', ['age', 'agebend', 'size']],
    ['+ 7d growth', ['age', 'agebend', 'size', 'growth']],
    ['+ category token share', ['age', 'agebend', 'size', 'growth', 'catshare']],
    ['+ chain token share', ['age', 'agebend', 'size', 'growth', 'catshare', 'chainshare']],
    ['+ parent/versioned flag', ODDS_MODE],
    ['Placebo: shuffled growth', [...ODDS_MODE, 'placebo']]];
  const dated = [...peers].sort((a, b) => a.listed < b.listed ? -1 : 1);
  const cut = dated[Math.floor(dated.length / 2)].listed;
  return trials.map(([label, mode]) => {
    const folds = [0, 1].map((f) => {
      const tr = peers.filter((p) => foldOf(p.slug) !== f);
      const te = peers.filter((p) => foldOf(p.slug) === f);
      const m = fitOdds(tr, mode);
      const pairs = te.map((p) => [m.predict(p), hasToken(p) ? 1 : 0]);
      return { brier: pairs.reduce((s, q) => s + (q[0] - q[1]) ** 2, 0) / pairs.length,
        auc: auc(pairs) };
    });
    const tr = dated.filter((p) => p.listed < cut), te = dated.filter((p) => p.listed >= cut);
    const m = fitOdds(tr, mode);
    const pairs = te.map((p) => [m.predict(p), hasToken(p) ? 1 : 0]);
    return { label, mode, folds,
      wf: { brier: pairs.reduce((s, q) => s + (q[0] - q[1]) ** 2, 0) / pairs.length,
        auc: auc(pairs) } };
  });
}

// ---- farm economics -------------------------------------------------------
const DEFAULT_PLAN = { deposit: 10000, share: 0.075, weeks: 12, carryRate: 0.04, tx: 15, hands: 2.75 };
function cheapestChain(p) {
  let best = p.chains[0] || 'Ethereum', gas = GAS[best] ?? 0.5;
  for (const c of p.chains) { const g = GAS[c] ?? 0.5; if (g < gas) { gas = g; best = c; } }
  return { chain: best, gas };
}
function farmMath(row, plan = DEFAULT_PLAN) {
  const { chain, gas } = cheapestChain(row);
  const fees = plan.tx * gas;
  const carry = plan.deposit * plan.carryRate * plan.weeks / 52;
  const drop = row.implied * plan.share * plan.deposit / Math.max(row.tvl, 50_000_000);
  const netFees = drop - fees, netCarry = netFees - carry;
  return { chain, gas, fees, carry, drop, netFees, netCarry,
    netHour: netFees / plan.hands,
    verdict: netCarry > 0 ? 'Farm now' : netFees > 0 ? 'Marginal' : 'Skip' };
}
const ACTION = { Dexs: 'swap a small amount both ways', Lending: 'supply and borrow a small amount',
  'Risk Curators': 'deposit in one named vault', 'Onchain Capital Allocator': 'deposit in one named vault',
  CDP: 'open a small collateral position', RWA: 'buy and hold a small position',
  Derivatives: 'open and close a small position', Yield: 'deposit in one named pool',
  'Yield Aggregator': 'deposit in one named vault', 'Basis Trading': 'deposit in one named vault',
  'Liquidity Manager': 'add a small liquidity position', 'Staking Pool': 'stake a small amount',
  Restaking: 'restake a small amount', 'Anchor BTC': 'deposit a small amount of BTC',
  Launchpad: 'join one launch pool with a small amount' };
function farmSteps(row, plan = DEFAULT_PLAN) {
  const f = farmMath(row, plan), act = ACTION[row.category] || 'use the main product with a small amount';
  const dep = '$' + plan.deposit.toLocaleString('en-US');
  return [
    `Day 1: create a fresh wallet for ${row.name} on ${f.chain}, its cheapest chain, and keep the recovery phrase offline. Cost $0, about 10 minutes, 0 transactions.`,
    `Day 1: open the official ${row.name} app from its own site or docs, check whether points or a season are announced, and bookmark it to dodge phishing clones. Cost $0, about 5 minutes.`,
    `Day 1: fund the wallet with the ${dep} plan amount plus a small ${f.chain} gas buffer, keeping the rest of your funds elsewhere. Cost about $${(2 * f.gas).toFixed(2)} gas, 10 minutes, 1 transaction.`,
    `Day 0-1: ${act} rather than spreading thin; one named position you can explain beats five you cannot. Cost about $${(3 * f.gas).toFixed(2)} gas, 25 minutes, 3 transactions.`,
    `Weekly for ${plan.weeks} weeks: repeat one qualifying action (a small top-up, swap, borrow or vote) so activity reads as one farmer over time, not one burst. Cost about $${f.gas.toFixed(2)} gas a week, 10 minutes a week.`,
    `Weekly, same sitting: check TVL trend, pool or vault health, and any exploit or depeg news; exit if TVL falls about 17% in a week. Cost $0, about 10 minutes, no transaction unless you exit.`,
    `Weekly: check the points or claim page from the bookmarked official app only; never sign a claim sent by DM or a link sent to you. Cost $0, about 5 minutes.`,
    `Week ${plan.weeks}: log wallet, dates, amounts and transaction hashes, then unwind in reverse order and move funds back to cold storage. Cost about $${f.gas.toFixed(2)} exit gas, 10 minutes, 1 transaction.`];
}

// ---- board ----------------------------------------------------------------
function buildBoard(snapshot, opts = {}) {
  const { buckets, ranked, comps, peers, watch } = classify(snapshot);
  for (const p of snapshot.protocols) p._age = ageDays(p, snapshot.asOf);
  const rand = rng(20261209);
  const shuffled = [...comps].sort(() => rand() - 0.5);
  comps.forEach((p, i) => { p._placebo = clamp((shuffled[i].change7d || 0) / 100, -0.5, 0.5); });
  const shuffledPeers = [...peers].sort(() => rand() - 0.5);
  peers.forEach((p, i) => { p._placebo = clamp((shuffledPeers[i].change7d || 0) / 100, -0.5, 0.5) * 2; });

  const value = fitValue(comps), odds = fitOdds(peers);
  // Leave-one-out residuals for honest bands.
  const loo = comps.map((p) => {
    const rest = comps.filter((q) => q !== p);
    const m = fitValue(rest);
    return { slug: p.slug, miss: m.predict(p) / p.mcap,
      logErr: Math.log10(m.predict(p)) - Math.log10(p.mcap) };
  });
  const absErr = loo.map((r) => Math.abs(r.logErr)).sort((a, b) => a - b);
  const q = (f) => absErr[Math.min(absErr.length - 1, Math.floor(f * absErr.length))];
  const bands = { inner: Math.pow(10, q(0.5)), outer: Math.pow(10, q(0.8)),
    looMiss: median(loo.map((r) => Math.max(r.miss, 1 / r.miss))),
    within3: loo.filter((r) => Math.abs(r.logErr) <= Math.log10(3)).length / loo.length };

  const rows = ranked.map((p) => {
    const launchValue = value.predict(p), tokenOdds = odds.predict(p);
    const row = { slug: p.slug, name: p.name, category: p.category || 'None',
      chains: p.chains, tvl: p.tvl, change7d: p.change7d, age: p._age, listed: p.listed,
      tier: watch.has(p.slug) ? 'Watchlist' : p.tvl >= snapshot.floor ? 'Off-list' : 'Early',
      launchValue, odds: tokenOdds, implied: launchValue * tokenOdds,
      catFactor: value.catFactor(p.category), chainFactor: value.chainFactor(p),
      catShare: odds.shares.cat.get(p.category || 'None') ?? odds.shares.base };
    row.farm = farmMath(row);
    row.farmSteps = farmSteps(row);
    return row;
  }).sort((a, b) => b.implied - a.implied);
  rows.forEach((r, i) => { r.rank = i + 1; });

  // Seeded bootstrap rank ranges: refit both models on resampled comps/peers.
  const boot = opts.bootstrap ?? 120, rankSamples = rows.map(() => []), farmHits = rows.map(() => 0);
  const bySlug = new Map(rows.map((r, i) => [r.slug, i]));
  for (let b = 0; b < boot; b++) {
    const bc = comps.map(() => comps[Math.floor(rand() * comps.length)]);
    const bp = peers.map(() => peers[Math.floor(rand() * peers.length)]);
    const bv = fitValue(bc), bo = fitOdds(bp);
    const scored = ranked.map((p) => ({ slug: p.slug, v: bv.predict(p) * bo.predict(p) }))
      .sort((a, z) => z.v - a.v);
    scored.forEach((s, i) => rankSamples[bySlug.get(s.slug)].push(i + 1));
    for (const r of rows) if (farmMath(r).verdict === 'Farm now') farmHits[bySlug.get(r.slug)]++;
  }
  rows.forEach((r, i) => {
    const s = rankSamples[i].sort((a, z) => a - z);
    r.rankLo = s[Math.floor(0.1 * s.length)] ?? r.rank;
    r.rankHi = s[Math.floor(0.9 * s.length)] ?? r.rank;
    r.verdictStability = boot ? farmHits[i] / boot : 1;
  });

  const totalImplied = rows.reduce((s, r) => s + r.implied, 0);
  return { buckets, ranked, comps, peers, value, odds, loo, bands, rows, totalImplied,
    accounting: Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, v.length])) };
}
function checksum(rows) {
  let h = 2166136261;
  const s = rows.map((r) => `${r.slug}:${Math.round(r.implied)}`).join('|');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// Classic-script export so the dashboard opens straight from file:// with no
// server and no network; Node loads the same file through require.
return { EXCLUDED, GAS, hasToken, versioned, wrappedName, setAsideReason,
  ageDays, clamp, sigmoid, foldOf, rng, solve, classify, valueDesign, fitValue,
  tokenShares, oddsDesign, ODDS_MODE, fitOdds, valueCourt, oddsCourt, DEFAULT_PLAN,
  cheapestChain, farmMath, farmSteps, buildBoard, checksum };
})();
if (typeof window !== 'undefined') window.LaunchModel = LaunchModel;
if (typeof module !== 'undefined' && module.exports) module.exports = LaunchModel;
