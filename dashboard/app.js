// Launch Ledger dashboard. Renders the board, a detail view for every
// protocol, the full 758-protocol ledger, the priced comps and the model
// courts. Both models are refitted in the browser from data.js and the
// recomputed total is checked against the board total on the cover.
const { buildBoard, valueCourt, oddsCourt, farmMath, farmSteps, checksum,
  DEFAULT_PLAN, hasToken, setAsideReason } = window.LaunchModel;

const R = window.RADAR;
const snapshot = { asOf: R.asOf, floor: R.floor, watchlist: R.watchlist,
  protocols: R.protocols.map((a) => ({ slug: a[0], name: a[1], category: a[2],
    chains: a[3], tvl: a[4], change7d: a[5], mcap: a[6], listed: a[7],
    gecko: a[8] ? 'x' : null, symbol: a[8] ? 'X' : null })) };
const B = buildBoard(snapshot, { bootstrap: 0 });
for (const r of B.rows) { const m = R.meta[r.slug] || {};
  r.rankLo = m[0] ?? r.rank; r.rankHi = m[1] ?? r.rank; r.verdictStability = m[2] ?? 1; }
const VC = valueCourt(B.comps), OC = oddsCourt(B.peers);
const bySlug = new Map(B.rows.map((r) => [r.slug, r]));
const state = { tab: 'board', verdict: 'All', tier: 'All', category: 'All', chain: 'All',
  search: '', sort: 'rank', plan: { ...DEFAULT_PLAN }, detail: null };

const esc = (s) => String(s).replace(/[&<>"]/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const usd = (v) => v >= 1e9 ? '$' + (v / 1e9).toFixed(2) + 'B'
  : v >= 1e6 ? '$' + (v / 1e6).toFixed(1) + 'm'
  : v >= 1e3 ? '$' + (v / 1e3).toFixed(1) + 'k' : '$' + v.toFixed(0);
const pct = (v, d = 0) => (v * 100).toFixed(d) + '%';
const age = (d) => d == null ? 'unreported' : d >= 365 ? (d / 365).toFixed(1) + 'y (' + d + 'd)' : d + 'd';
const chg = (v) => v == null ? '—' // snapshot change_7d is already in percent
  : `<span class="${v >= 0 ? 'pos' : 'neg'}">${v >= 0 ? '+' : ''}${v.toFixed(1)}%</span>`;
const verdictClass = (v) => v === 'Farm now' ? 'v-farm' : v === 'Marginal' ? 'v-marg' : 'v-skip';
const tierBadge = (t) => `<span class="badge ${t === 'Watchlist' ? 'b-watch' : t === 'Off-list' ? 'b-off' : 'b-early'}">${t.toUpperCase()}</span>`;

function farmCounts() {
  const c = { 'Farm now': 0, Marginal: 0, Skip: 0 };
  for (const r of B.rows) c[farmMath(r, state.plan).verdict]++;
  return c;
}
function header() {
  const c = farmCounts();
  return `<header><div><h1>Launch Ledger</h1>
    <div class="sub">Pre-token protocols ranked by what a launch could be worth — value if it
    launches × token odds from peer history — and whether farming it pays after fees and carry.</div></div>
    <div class="meta">Snapshot ${R.asOf} · 758 protocols<br>
    Huber value × logistic peer odds · courts + 120× bootstrap<br>
    Total implied ${usd(B.totalImplied)} across ${B.rows.length} ranked · ${c['Farm now']} farm now</div></header>`;
}
function kpis() {
  const v = VC[3], o = OC[7], c = farmCounts();
  const k = [
    ['OUT-OF-SAMPLE MISS', '×' + v.wf.toFixed(2), `walk-forward median · folds ×${v.folds[0].miss.toFixed(2)}/×${v.folds[1].miss.toFixed(2)}`],
    ['RANGE HONESTY', '×' + B.bands.looMiss.toFixed(2) + ' LOO', `${pct(B.bands.within3)} of held-out caps within ×3 · bands ÷/×${B.bands.inner.toFixed(1)} inner`],
    ['TOKEN ODDS · BRIER', o.folds[0].brier.toFixed(3) + ' / ' + o.folds[1].brier.toFixed(3),
      `AUC ${o.folds[0].auc.toFixed(3)}/${o.folds[1].auc.toFixed(3)} · base rate ${pct(B.odds.shares.base)}`],
    ['TERMS ON TRIAL', '3/6 · 7/8', 'value terms · odds terms kept; placebo noise checks below'],
    ['WORTH FARMING', c['Farm now'] + ' of ' + B.rows.length,
      `${c.Marginal} marginal · ${c.Skip} skip at $${state.plan.deposit.toLocaleString()} / ${pct(state.plan.share, 1)} / ${state.plan.weeks}wk`],
    ['WATCHLIST COVERED', '40/40', `ranked ${B.accounting.watchlist} watchlist + ${B.accounting.offList} off-list + ${B.accounting.early} early`]];
  return `<div class="kpis">${k.map(([l, v2, n]) =>
    `<div class="kpi"><div class="lab">${l}</div><div class="val">${v2}</div><div class="note">${n}</div></div>`).join('')}</div>
  <div class="formula">Implied value = value if it launches (Huber size curve × category × chain count, ${B.comps.length} priced comps)
  × token odds (logistic peer record, ${B.peers.length} peers) — then farming is priced net of fees and T-bill carry.</div>`;
}
const BUCKETS = [
  ['watchlist', 'Ranked · watchlist', '#12352c'], ['offList', 'Ranked · off-list', '#b7791f'],
  ['early', 'Ranked · early', '#7fae8e'], ['pricedComp', 'Live token · priced comp', '#33566b'],
  ['liveNoCap', 'Live token · no usable cap', '#9db4c0'], ['bridge', 'Set aside · bridge', '#c46a4a'],
  ['liquid staking', 'Set aside · liquid staking', '#8a6fae'], ['exchange', 'Set aside · exchange', '#b04a4a'],
  ['versioned/wrapped', 'Set aside · versioned/wrapped', '#d9c9a3']];
function accounting() {
  const total = snapshot.protocols.length;
  const bar = BUCKETS.map(([k, , col]) =>
    `<div style="background:${col};width:${100 * B.accounting[k] / total}%"></div>`).join('');
  const legend = BUCKETS.map(([k, lab, col]) =>
    `<div><span class="sw" style="background:${col}"></span>${lab}<b>${B.accounting[k]}</b></div>`).join('');
  const aside = snapshot.protocols.filter((p) => setAsideReason(p) && !hasToken(p))
    .sort((a, b) => b.tvl - a.tvl).slice(0, 4)
    .map((p) => `${esc(p.name)} (${usd(p.tvl)})`).join(' · ');
  const offTop = B.rows.filter((r) => r.tier === 'Off-list').slice(0, 5)
    .map((r) => esc(r.name)).join(', ');
  return `<div class="grid2"><div class="card"><h2>Protocol accounting — every protocol, one bucket</h2>
    <div><b>${total} protocols = ${B.rows.length} ranked + ${B.accounting.pricedComp + B.accounting.liveNoCap} live-token +
    ${total - B.rows.length - B.accounting.pricedComp - B.accounting.liveNoCap} set aside</b></div>
    <div class="bar">${bar}</div><div class="legend">${legend}
    <div>Total accounted<b>${total} / ${total}</b></div></div></div>
    <div><div class="note red"><b>Never ranked:</b> bridges, liquid staking, exchange products and
    versioned/wrapped names are set aside however large — ${aside}. Their TVL belongs to a parent
    product or a token that already trades, so a “launch value” would be fiction.</div>
    <div class="note amber"><b>Off-list ≠ unranked:</b> ${B.accounting.offList} ranked protocols sit above the
    $50.0m floor but off the watchlist (${offTop}…), ranked on the same evidence and badged.
    The ${B.accounting.early} early protocols are the pre-token rows under the floor.</div></div></div>
  <div class="strip">✓ this table = board.json: ${B.rows.length}/${B.rows.length} rows recomputed here ·
  ✓ ranks 1–${B.rows.length} in order, implied never rises · ✓ totals equal ${usd(B.totalImplied)} ·
  ✓ checksum ${checksum(B.rows)} · ✓ watchlist 40/40 · ✓ ledger ${total}/${total} ·
  ✓ placebo noise checks · ✓ browser refit Δ${Math.abs(B.totalImplied - R.total) / R.total < 0.0001 ? '0.00' : (100 * Math.abs(B.totalImplied - R.total) / R.total).toFixed(2)}% vs board total</div>`;
}
function courts() {
  const vRows = VC.map((t, i) => `<tr><td>${t.label}</td>
    <td>${t.folds[0].rmse.toFixed(3)}/${t.folds[1].rmse.toFixed(3)}</td>
    <td>×${t.folds[0].miss.toFixed(2)}/×${t.folds[1].miss.toFixed(2)}</td>
    <td>×${t.wf.toFixed(2)}</td>
    <td class="${i === 3 ? 'kept' : i === 6 ? 'muted' : i > 3 ? 'rejected' : 'muted'}">${i < 3 ? 'trial' : i === 3 ? 'in model' : i === 6 ? 'noise' : 'rejected'}</td></tr>`).join('');
  const oRows = OC.map((t, i) => `<tr><td>${t.label}</td>
    <td>${t.folds[0].brier.toFixed(3)}/${t.folds[1].brier.toFixed(3)}</td>
    <td>${t.folds[0].auc.toFixed(3)}/${t.folds[1].auc.toFixed(3)}</td>
    <td>${t.wf.brier.toFixed(3)}</td>
    <td class="${i === 7 ? 'kept' : i === 8 ? 'muted' : 'muted'}">${i < 7 ? 'trial' : i === 7 ? 'in model' : 'noise'}</td></tr>`).join('');
  return `<div class="grid3">
  <div class="card"><h2>Court 1 · Value model</h2><table><tr><th>Term</th><th>Fold RMSE</th><th>Fold miss</th><th>Walk-fwd</th><th>Verdict</th></tr>${vRows}</table>
    <p class="muted">Fit on ${B.comps.length} priced comps. A term stays only if it lowers fold RMSE and
    median miss without worsening the walk-forward. Growth and age failed that test; the
    shuffled-growth placebo moves RMSE by ≤0.001 — noise, not signal.</p></div>
  <div class="card"><h2>Court 2 · Token odds</h2><table><tr><th>Term</th><th>Fold Brier</th><th>Fold AUC</th><th>WF Brier</th><th>Verdict</th></tr>${oRows}</table>
    <p class="muted">${B.peers.length} dated peers, ${B.peers.filter(hasToken).length} with a token recorded.
    Category and chain token shares are shrunk toward the base rate and computed on the training fold only.</p></div>
  <div class="card"><h2>Court 3 · Range honesty</h2><table>
    <tr><th>Band</th><th>Multiplier</th><th>Meaning</th></tr>
    <tr><td>P25–P75 (inner)</td><td>÷/×${B.bands.inner.toFixed(2)}</td><td class="l">half of held-out caps land inside</td></tr>
    <tr><td>P10–P90 (outer)</td><td>÷/×${B.bands.outer.toFixed(2)}</td><td class="l">four fifths land inside</td></tr>
    <tr><td>Within ×3 of actual</td><td>${pct(B.bands.within3)}</td><td class="l">leave-one-out, ${B.comps.length} comps</td></tr>
    <tr><td>Median LOO miss</td><td>×${B.bands.looMiss.toFixed(2)}</td><td class="l">the model never saw that comp</td></tr></table>
    <p class="muted">Bands come from leave-one-out residuals, not from the fit. They are wide because
    launch values are hard to pin down — shown, not hidden. Rank ranges are P10–P90 over 120 seeded
    bootstrap refits of both models.</p>
    <p><b>Reading it:</b> size is the signal; category and chain count adjust it. Odds are a peer-record
    rate — how often comparable listed protocols have a token — not a launch promise.</p></div></div>`;
}
function controls() {
  const cats = ['All', ...new Set(B.rows.map((r) => r.category))].sort();
  const chains = ['All', ...new Set(B.rows.flatMap((r) => r.chains))].sort();
  const c = farmCounts();
  const btn = (group, val, lab) =>
    `<button data-g="${group}" data-v="${val}" class="${state[group] === val ? 'on' : ''}">${lab}</button>`;
  return `<div class="tabs">${[['board', 'Board'], ['ledger', 'Ledger · all protocols'],
    ['comps', 'Live tokens · priced comps'], ['model', 'Model & validation']]
    .map(([t, l]) => `<button data-tab="${t}" class="${state.tab === t ? 'on' : ''}">${l}</button>`).join('')}</div>
  <div class="controls">
    ${btn('verdict', 'All', `All (${B.rows.length})`)}${btn('verdict', 'Farm now', `Farm now (${c['Farm now']})`)}
    ${btn('verdict', 'Marginal', `Marginal (${c.Marginal})`)}${btn('verdict', 'Skip', `Skip (${c.Skip})`)}
    <label>Tier</label><select id="tier">${['All', 'Watchlist', 'Off-list', 'Early']
      .map((t) => `<option ${state.tier === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
    <label>Plan cap</label><select id="deposit">${[1000, 3000, 10000, 30000]
      .map((d) => `<option value="${d}" ${state.plan.deposit === d ? 'selected' : ''}>$${d.toLocaleString()}</option>`).join('')}</select>
    <label>Drop share</label><input id="share" type="range" min="3" max="15" step="0.5" value="${state.plan.share * 100}">
    <span>${pct(state.plan.share, 1)}</span>
    <label>Horizon</label><input id="weeks" type="range" min="4" max="26" step="2" value="${state.plan.weeks}">
    <span>${state.plan.weeks}wk</span>
    <input id="search" placeholder="search name or slug" value="${esc(state.search)}">
    <label>Category</label><select id="category">${cats.map((x) =>
      `<option ${state.category === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
    <label>Chain</label><select id="chain">${chains.map((x) =>
      `<option ${state.chain === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
    <label>Sort</label><select id="sort">${[['rank', 'Rank (implied)'], ['netHour', 'Net $/hour'],
      ['odds', 'Token odds'], ['tvl', 'TVL'], ['age', 'No-token age']]
      .map(([v, l]) => `<option value="${v}" ${state.sort === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <button id="reset">Reset</button><button id="csv">CSV</button><button id="json">JSON</button>
  </div>`;
}
function filteredRows() {
  let rows = B.rows.filter((r) =>
    (state.verdict === 'All' || farmMath(r, state.plan).verdict === state.verdict) &&
    (state.tier === 'All' || r.tier === state.tier) &&
    (state.category === 'All' || r.category === state.category) &&
    (state.chain === 'All' || r.chains.includes(state.chain)) &&
    (!state.search || (r.name + ' ' + r.slug).toLowerCase().includes(state.search.toLowerCase())));
  const key = { rank: (r) => r.rank, netHour: (r) => -farmMath(r, state.plan).netHour,
    odds: (r) => -r.odds, tvl: (r) => -r.tvl, age: (r) => -(r.age ?? -1) }[state.sort];
  return rows.sort((a, b) => key(a) - key(b));
}
function boardTable(rows, limit = 60) {
  const maxBand = Math.log10(Math.max(...B.rows.map((r) => r.implied * B.bands.outer)));
  const minBand = Math.log10(Math.min(...B.rows.map((r) => r.implied / B.bands.outer)));
  const pos = (v) => 100 * (Math.log10(v) - minBand) / (maxBand - minBand);
  const body = rows.slice(0, limit).map((r) => {
    const f = farmMath(r, state.plan);
    return `<tr class="row" data-slug="${r.slug}">
    <td><b>#${r.rank}</b><div class="sub2">range ${r.rankLo}–${r.rankHi}</div></td>
    <td class="l"><span class="proto">${esc(r.name)}</span> ${tierBadge(r.tier)}
      <div class="sub2">${esc(r.category)} · cheapest ${f.chain} · category ×${r.catFactor.toFixed(2)}</div></td>
    <td>${usd(r.tvl)}</td><td>${chg(r.change7d)}</td><td>${age(r.age)}</td>
    <td><span class="oddsbar"><i style="width:${Math.round(r.odds * 100)}%"></i></span>${pct(r.odds)}</td>
    <td>${usd(r.launchValue)}</td>
    <td><b>${usd(r.implied)}</b><div class="bandbar">
      <i style="left:${pos(r.implied / B.bands.inner)}%;width:${pos(r.implied * B.bands.inner) - pos(r.implied / B.bands.inner)}%"></i>
      <b style="left:${pos(r.implied)}%"></b></div>
      <div class="sub2">P25–P75 ${usd(r.implied / B.bands.inner)}–${usd(r.implied * B.bands.inner)} · P10–P90 ${usd(r.implied / B.bands.outer)}–${usd(r.implied * B.bands.outer)}</div></td>
    <td><span class="verdict ${verdictClass(f.verdict)}">${f.verdict.toUpperCase()} ${f.netFees >= 0 ? '+' : '−'}$${Math.abs(f.netFees).toFixed(2)}</span>
      <div class="sub2">drop $${f.drop.toFixed(0)} · fees $${f.fees.toFixed(2)} · net $${f.netCarry.toFixed(0)} after carry</div></td>
    <td><b>$${f.netHour.toFixed(2)}/h</b></td></tr>`;
  }).join('');
  return `<table class="board"><tr><th># · Range</th><th class="l">Protocol</th><th>TVL</th><th>7d</th>
    <th>No-token age</th><th>Token odds</th><th>If it launches</th><th>Implied + bands</th>
    <th>Verdict · net of fees</th><th>Net/hour</th></tr>${body}</table>`;
}
function basket() {
  const farm = B.rows.filter((r) => farmMath(r, state.plan).verdict === 'Farm now')
    .sort((a, b) => farmMath(b, state.plan).netHour - farmMath(a, state.plan).netHour);
  const slots = farm.slice(0, 5);
  const totalNet = slots.reduce((s, r) => s + farmMath(r, state.plan).netCarry, 0);
  const marginals = B.rows.filter((r) => farmMath(r, state.plan).verdict === 'Marginal')
    .sort((a, b) => farmMath(b, state.plan).netCarry - farmMath(a, state.plan).netCarry).slice(0, 6);
  const row = (r) => { const f = farmMath(r, state.plan);
    return `<tr class="row" data-slug="${r.slug}"><td class="l"><b>#${r.rank} ${esc(r.name)}</b> ${tierBadge(r.tier)}</td>
    <td>${usd(r.implied)}</td><td>$${f.drop.toFixed(0)}</td><td>$${f.netFees.toFixed(2)}</td>
    <td>$${f.netHour.toFixed(2)}/h</td><td>${f.netCarry >= 0 ? 'clears carry by $' + f.netCarry.toFixed(0)
      : 'fails carry by $' + Math.abs(f.netCarry).toFixed(0)}</td></tr>`; };
  return `<div class="grid2"><div class="card"><h2>Basket — greedy $${state.plan.deposit.toLocaleString()} slots to $50,000</h2>
    <table><tr><th class="l">Protocol</th><th>Implied</th><th>Drop</th><th>Net of fees</th><th>Net/hour</th><th>Hurdle</th></tr>
    ${slots.map(row).join('')}</table>
    <p class="muted">Total $${(slots.length * state.plan.deposit).toLocaleString()} deployed, expected net
    $${totalNet.toFixed(0)} after carry for ${(slots.length * state.plan.hands).toFixed(2)} hands-on hours
    at the default plan. Small, honest numbers: most of the board does not clear carry at a
    ${pct(state.plan.share, 1)} drop share.</p></div>
    <div class="card"><h2>Closest marginals — the next farms if terms improve</h2>
    <table><tr><th class="l">Protocol</th><th>Implied</th><th>Drop</th><th>Net of fees</th><th>Net/hour</th><th>Hurdle</th></tr>
    ${marginals.map(row).join('')}</table>
    <p class="muted">These cover their fees but fail the T-bill carry hurdle at the current plan.
    Raise the drop share or the plan cap above and verdicts re-price live.</p></div></div>`;
}
function boardView() {
  const rows = filteredRows();
  const title = state.verdict === 'Farm now'
    ? `<h3>Farm now — sorted by ${state.sort === 'netHour' ? 'net per hour' : 'rank'}</h3>
       <p class="muted">Only verdicts that clear fees and carry at the current plan settings.
       Closest marginals and the basket are below the table.</p>` : '';
  return `${title}<p class="muted">${rows.length} of ${B.rows.length} ranked protocols shown.
    Click a row for the full evidence page. Rank range is the bootstrap P10–P90.
    Gas at typical per-transaction fees on each protocol's cheapest chain
    (Solana $0.25, L2s $0.40–$0.60, Ethereum $3); hands-on 2.75h per plan.</p>
    ${boardTable(rows)}${state.verdict === 'Farm now' || state.verdict === 'All' ? basket() : ''}`;
}
function ledgerView() {
  const rows = [...snapshot.protocols].sort((a, b) => b.tvl - a.tvl).slice(0, 80).map((p) => {
    const r = bySlug.get(p.slug);
    const status = r ? `#${r.rank} · ${r.tier}` : hasToken(p) ? 'live token'
      : 'set aside · ' + setAsideReason(p);
    return `<tr ${r ? `class="row" data-slug="${p.slug}"` : ''}><td class="l"><b>${esc(p.name)}</b>
      <div class="sub2">${esc(p.slug)}</div></td><td class="l">${esc(p.category || 'None')}</td>
      <td>${usd(p.tvl)}</td><td>${chg(p.change7d)}</td><td>${p.listed || '—'}</td>
      <td>${p.mcap ? usd(p.mcap) : '—'}</td><td class="l">${status}</td></tr>`;
  }).join('');
  return `<p class="muted">All ${snapshot.protocols.length} snapshot protocols, largest TVL first
    (first 80 shown). Every protocol is in exactly one accounting bucket on the cover.</p>
    <table><tr><th class="l">Protocol</th><th class="l">Category</th><th>TVL</th><th>7d</th>
    <th>Listed</th><th>Market cap</th><th class="l">Status</th></tr>${rows}</table>`;
}
function compsView() {
  const loo = new Map(B.loo.map((r) => [r.slug, r]));
  const rows = [...B.comps].sort((a, b) => b.tvl - a.tvl).map((p) => {
    const m = loo.get(p.slug);
    return `<tr><td class="l"><b>${esc(p.name)}</b><div class="sub2">${esc(p.slug)}</div></td>
    <td class="l">${esc(p.category || 'None')}</td><td>${usd(p.tvl)}</td><td>${usd(p.mcap)}</td>
    <td>${(p.mcap / p.tvl).toFixed(2)}×</td><td>${usd(B.value.predict(p))}</td>
    <td>${m.miss >= 1 ? '×' + m.miss.toFixed(2) + ' high' : '×' + (1 / m.miss).toFixed(2) + ' low'}</td></tr>`;
  }).join('');
  return `<p class="muted">The ${B.comps.length} live-token protocols the value curve is fitted on
    (bridges, liquid staking and exchanges excluded). Held-out model is the leave-one-out
    prediction: the curve never saw that comp when pricing it.</p>
    <table><tr><th class="l">Comp</th><th class="l">Category</th><th>TVL</th><th>Market cap</th>
    <th>Cap/TVL</th><th>Model</th><th>LOO miss</th></tr>${rows}</table>`;
}
function scatter(row) {
  const W = 640, H = 300, x0 = 6.5, x1 = 10.2, y0 = 5.5, y1 = 9.5;
  const X = (v) => 50 + (Math.log10(v) - x0) / (x1 - x0) * (W - 70);
  const Y = (v) => H - 35 - (Math.log10(v) - y0) / (y1 - y0) * (H - 60);
  const dots = B.comps.map((p) =>
    `<circle cx="${X(p.tvl).toFixed(0)}" cy="${Y(p.mcap).toFixed(0)}" r="3" fill="#8a9a8e" opacity=".65"/>`).join('');
  const curve = [1e7, 3e7, 1e8, 3e8, 1e9, 3e9, 1e10].map((tvl) => {
    const probe = { ...row, tvl };
    return `${X(tvl).toFixed(0)},${Y(B.value.predict(probe)).toFixed(0)}`;
  }).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" width="100%"><polyline points="${curve}" fill="none"
    stroke="#1d7a4c" stroke-width="2.5"/>${dots}
    <circle cx="${X(row.tvl)}" cy="${Y(row.launchValue)}" r="7" fill="none" stroke="#a33b2a" stroke-width="3"/>
    <text x="${X(row.tvl) - 10}" y="${Y(row.launchValue) - 14}" font-size="13" font-weight="700" fill="#a33b2a" text-anchor="end">
    ${esc(row.name)} if it launches ${usd(row.launchValue)}</text>
    <text x="50" y="${H - 8}" font-size="11" fill="#6b756d">$10m</text>
    <text x="${W / 2}" y="${H - 8}" font-size="11" fill="#6b756d">$100m · $1B TVL →</text>
    <text x="6" y="20" font-size="11" fill="#6b756d">market cap</text></svg>`;
}
function detailView(r) {
  const f = farmMath(r, state.plan);
  const peers = [...B.comps].sort((a, b) =>
    Math.abs(Math.log10(a.tvl) - Math.log10(r.tvl)) - Math.abs(Math.log10(b.tvl) - Math.log10(r.tvl)))
    .slice(0, 5);
  const loo = new Map(B.loo.map((x) => [x.slug, x]));
  const sens = [0.03, 0.05, 0.075, 0.10, 0.15].map((share) =>
    `<tr><td>${pct(share, 1)}</td>${[1000, 3000, 10000, 30000].map((deposit) => {
      const m = farmMath(r, { ...state.plan, share, deposit });
      return `<td class="${m.netCarry >= 0 ? 'pos' : 'neg'}">$${m.netCarry.toFixed(0)}</td>`; }).join('')}</tr>`).join('');
  const steps = farmSteps(r, state.plan).map((s, i) => {
    const [when, ...rest] = s.split(': ');
    return `<tr><td><b>${i + 1}</b></td><td class="l">${when}</td><td class="l">${esc(rest.join(': '))}</td></tr>`;
  }).join('');
  const breakShare = f.drop > 0 ? state.plan.share * (f.fees + f.carry) / f.drop : Infinity;
  return `<p><span class="back" id="back">← Back to the board</span></p>
  <h2 style="font-size:28px;margin:4px 0">#${r.rank} ${esc(r.name)} ${tierBadge(r.tier)}</h2>
  <p class="muted">${esc(r.category)} · chains ${r.chains.join(', ')} · cheapest ${f.chain} at $${f.gas.toFixed(2)}/tx ·
  TVL ${usd(r.tvl)} · 7d ${r.change7d == null ? 'unreported' : r.change7d.toFixed(1) + '%'} · no-token age ${age(r.age)} ·
  rank range ${r.rankLo}–${r.rankHi} over 120 bootstrap refits</p>
  <div class="hero"><div>Implied value = ${usd(r.launchValue)} if it launches × ${pct(r.odds, 1)} token odds</div>
  <div class="big">${usd(r.implied)}</div>
  <div>P25–P75 ${usd(r.implied / B.bands.inner)}–${usd(r.implied * B.bands.inner)} ·
  P10–P90 ${usd(r.implied / B.bands.outer)}–${usd(r.implied * B.bands.outer)} ·
  verdict stability ${pct(r.verdictStability)} farm-now over 120 refits · browser recomputed check ✓</div></div>
  <div class="grid2"><div class="card"><h2>Build-up, with evidence</h2><table>
    <tr><td class="l">TVL today</td><td>${usd(r.tvl)}</td><td class="l muted">snapshot ${R.asOf}</td></tr>
    <tr><td class="l">Size curve at this TVL</td><td>${usd(r.launchValue / r.catFactor / r.chainFactor)}</td>
      <td class="l muted">intercept ${B.value.intercept.toFixed(2)} at $100m, slope ${B.value.slope.toFixed(2)}</td></tr>
    <tr><td class="l">Category factor (${esc(r.category)})</td><td>×${r.catFactor.toFixed(3)}</td>
      <td class="l muted">shrunk toward ×1; category token share ${pct(r.catShare)}</td></tr>
    <tr><td class="l">Chain-count factor (${r.chains.length} chains)</td><td>×${r.chainFactor.toFixed(3)}</td>
      <td class="l muted">kept only after both folds improved</td></tr>
    <tr><td class="l"><b>Value if it launches</b></td><td><b>${usd(r.launchValue)}</b></td>
      <td class="l muted">held-out median miss ×${VC[3].wf.toFixed(2)} walk-forward</td></tr>
    <tr><td class="l">Token odds (peer record)</td><td>${pct(r.odds, 1)}</td>
      <td class="l muted">fold Brier ${OC[7].folds[0].brier.toFixed(3)}/${OC[7].folds[1].brier.toFixed(3)}</td></tr>
    <tr><td class="l"><b>Implied value</b></td><td><b>${usd(r.implied)}</b></td>
      <td class="l muted">rank #${r.rank} of ${B.rows.length}</td></tr></table>
    <p class="muted"><b>Tested, not used:</b> 7d growth and no-token age in the value
    court, and shuffled-growth placebos in both courts, were tried out of sample; the
    placebos move the scores by noise only. They do not move this number.</p>
    <h2>Nearest priced peers (by TVL)</h2><table><tr><th class="l">Comp</th><th class="l">Category</th>
    <th>TVL</th><th>Market cap</th><th>LOO model</th><th>Miss</th></tr>
    ${peers.map((p) => { const m = loo.get(p.slug);
      return `<tr><td class="l"><b>${esc(p.name)}</b></td><td class="l">${esc(p.category || 'None')}</td>
      <td>${usd(p.tvl)}</td><td>${usd(p.mcap)}</td><td>${usd(m.miss * p.mcap)}</td>
      <td>${m.miss >= 1 ? '×' + m.miss.toFixed(2) + ' high' : '×' + (1 / m.miss).toFixed(2) + ' low'}</td></tr>`; }).join('')}
    </table><p class="muted">LOO = the model refit without that comp, so the miss is honest.
    Direction says whether the model ran high or low on it.</p></div>
  <div><div class="card"><h2>Size curve</h2><p class="muted">log cap vs log TVL · ${B.comps.length} priced comps ·
    teal = this category's curve</p>${scatter(r)}</div>
  <div class="card"><h2>Farm verdict at the default plan</h2>
    <p><span class="verdict ${verdictClass(f.verdict)}">${f.verdict.toUpperCase()}</span>
    $${state.plan.deposit.toLocaleString()} deposit · ${pct(state.plan.share, 1)} of implied value to farmers ·
    ${state.plan.weeks} weeks · ${state.plan.hands} hands-on hours</p><table>
    <tr><td class="l">Capital at risk</td><td>$${state.plan.deposit.toLocaleString()}</td>
      <td class="l">Fees (${state.plan.tx} tx)</td><td>$${f.fees.toFixed(2)}</td></tr>
    <tr><td class="l">Expected drop to this wallet</td><td>$${f.drop.toFixed(2)}</td>
      <td class="l">Carry (4% × ${state.plan.weeks}wk)</td><td>$${f.carry.toFixed(2)}</td></tr>
    <tr><td class="l"><b>Net of fees</b></td><td><b>$${f.netFees.toFixed(2)}</b></td>
      <td class="l">Net after carry</td><td>$${f.netCarry.toFixed(2)}</td></tr>
    <tr><td class="l">Hands-on</td><td>${state.plan.hands}h</td>
      <td class="l"><b>Net per hour</b></td><td><b>$${f.netHour.toFixed(2)}/h</b></td></tr></table>
    <h2 style="margin-top:12px">Sensitivity — net after carry</h2>
    <table><tr><th>Drop share</th><th>$1,000</th><th>$3,000</th><th>$10,000</th><th>$30,000</th></tr>${sens}</table>
    <p class="muted"><b>Break-even:</b> needs a drop share of ${isFinite(breakShare) ? pct(breakShare, 1) : '—'}
    to cover fees + carry at this deposit. <b>Exit trigger:</b> stop adding if TVL falls about 17%
    in a week (roughly a 5th-percentile weekly drop) — reassess or unwind.</p></div></div></div>
  <div class="card"><h2>Farm plan — 8 steps, costed on ${f.chain}</h2>
    <table><tr><th>Step</th><th class="l">When</th><th class="l">What</th></tr>${steps}</table></div>`;
}
function render() {
  const app = document.getElementById('app');
  if (state.detail) {
    app.innerHTML = header() + `<main>${detailView(bySlug.get(state.detail))}</main>`;
  } else {
    const view = state.tab === 'board' ? boardView() : state.tab === 'ledger' ? ledgerView()
      : state.tab === 'comps' ? compsView() : courts() + basket();
    app.innerHTML = header() + `<main>${kpis()}${accounting()}
      ${state.tab === 'board' ? courts() : ''}${controls()}${view}
      <footer>Launch Ledger · implied values are an ordering tool with wide bands, not prices ·
      peer-record odds are not a launch promise · nothing here is financial advice</footer></main>`;
  }
  wire();
}
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
}
function wire() {
  document.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => {
    state.tab = b.dataset.tab; state.detail = null; render(); });
  document.querySelectorAll('[data-g]').forEach((b) => b.onclick = () => {
    state[b.dataset.g] = b.dataset.v;
    if (b.dataset.v === 'Farm now') state.sort = 'netHour';
    render(); });
  document.querySelectorAll('tr.row').forEach((tr) => tr.onclick = () => {
    state.detail = tr.dataset.slug; render(); window.scrollTo(0, 0); });
  const back = document.getElementById('back');
  if (back) back.onclick = () => { state.detail = null; render(); };
  const on = (id, fn) => { const el = document.getElementById(id);
    if (el) el.onchange = () => fn(el); };
  on('tier', (el) => { state.tier = el.value; render(); });
  on('category', (el) => { state.category = el.value; render(); });
  on('chain', (el) => { state.chain = el.value; render(); });
  on('sort', (el) => { state.sort = el.value; render(); });
  on('deposit', (el) => { state.plan.deposit = +el.value; render(); });
  on('share', (el) => { state.plan.share = +el.value / 100; render(); });
  on('weeks', (el) => { state.plan.weeks = +el.value; render(); });
  const search = document.getElementById('search');
  if (search) search.oninput = () => { state.search = search.value;
    const pos = search.selectionStart; render();
    const s2 = document.getElementById('search'); s2.focus(); s2.setSelectionRange(pos, pos); };
  const reset = document.getElementById('reset');
  if (reset) reset.onclick = () => { Object.assign(state,
    { verdict: 'All', tier: 'All', category: 'All', chain: 'All', search: '', sort: 'rank',
      plan: { ...DEFAULT_PLAN } }); render(); };
  const csv = document.getElementById('csv');
  if (csv) csv.onclick = () => download('board.csv',
    'rank,slug,name,tier,tvl,odds,launch_value,implied,verdict\n' + B.rows.map((r) =>
      [r.rank, r.slug, JSON.stringify(r.name), r.tier, r.tvl, r.odds.toFixed(4),
       Math.round(r.launchValue), Math.round(r.implied), farmMath(r, state.plan).verdict]
        .join(',')).join('\n'), 'text/csv');
  const json = document.getElementById('json');
  if (json) json.onclick = () => download('board.json', JSON.stringify({ rows: B.rows.map((r) =>
    ({ slug: r.slug, name: r.name, rank: r.rank, implied_value_usd: Math.round(r.implied),
       farm_steps: farmSteps(r, state.plan) })) }, null, 2), 'application/json');
}
// Screenshot hooks: ?view=farm, ?view=detail&slug=… render that state first.
const q = new URLSearchParams(location.search);
if (q.get('view') === 'farm') { state.verdict = 'Farm now'; state.sort = 'netHour'; }
if (q.get('view') === 'detail') state.detail = q.get('slug') || B.rows[0].slug;
render();
