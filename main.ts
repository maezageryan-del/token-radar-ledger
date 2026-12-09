// Launch Ledger — token-radar-01 entry (Node 22, standard library only).
// Reads the sealed snapshot (/input/snapshot.json, --input, or
// MAKEFUN_INPUT_DIR), fits the model in dashboard/model.js, writes
// board.json + data.js, copies dashboard/ and screenshots/, and writes
// dossier.json with the vendored make.fun library. Deterministic: the same
// snapshot produces byte-identical board.json and dossier.json.
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync,
  statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
// Plain JS shared with the browser dashboard (classic script, require-loaded).
const { buildBoard } = createRequire(import.meta.url)('./dashboard/model.js');
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

const inputArg = arg('input', process.env.MAKEFUN_INPUT_DIR ?? '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`launch ledger: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const raw = JSON.parse(readFileSync(inputFile, 'utf8'));
const snapshot = {
  asOf: raw.as_of, floor: raw.floor_usd, watchlist: raw.watchlist,
  protocols: raw.protocols.map((p: any) => ({
    slug: p.slug, name: p.name, category: p.category, chains: p.chains,
    tvl: p.tvl_usd, change7d: p.change_7d, mcap: p.mcap_usd,
    listed: p.listed_at, gecko: p.gecko_id, symbol: p.symbol })),
};

const B = buildBoard(snapshot, { bootstrap: 120 });
const rows = B.rows;
const watch = new Set(snapshot.watchlist);
if (rows.length < 100 || !rows.every((r: any, i: number) => r.rank === i + 1) ||
    ![...watch].every((s) => rows.some((r: any) => r.slug === s)) ||
    rows.some((r: any, i: number) => i > 0 && r.implied > rows[i - 1].implied + 1e-9)) {
  process.stderr.write('launch ledger: board fails the gate shape (rows/ranks/watchlist/order)\n');
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), JSON.stringify({ rows: rows.map((r: any) => ({
  slug: r.slug, name: r.name, rank: r.rank,
  implied_value_usd: Math.max(1, Math.round(r.implied)),
  farm_steps: r.farmSteps,
  tier: r.tier, category: r.category, tvl_usd: r.tvl,
  token_odds: Number(r.odds.toFixed(4)),
  value_if_launches_usd: Math.round(r.launchValue),
  verdict: r.farm.verdict })) }) + '\n');

const meta: Record<string, number[]> = {};
for (const r of rows) meta[r.slug] = [r.rankLo, r.rankHi, Number(r.verdictStability.toFixed(3))];
const data = {
  asOf: snapshot.asOf, floor: snapshot.floor, watchlist: snapshot.watchlist,
  total: B.totalImplied, meta,
  protocols: snapshot.protocols.map((p: any) => [p.slug, p.name, p.category, p.chains,
    p.tvl, p.change7d, p.mcap, p.listed, p.gecko || p.symbol ? 1 : 0]) };
writeFileSync(join(out, 'data.js'), `window.RADAR = ${JSON.stringify(data)};\n`);

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}
copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3 || shots.some((n) => !IMAGE_NAME.test(n))) {
  process.stderr.write(`launch ledger: screenshots/ holds ${shots.length} usable images: hand in 3 (board, detail, filtered)\n`);
  process.exit(1);
}
writeFileSync(join(out, 'dossier.json'), buildDossier(out, {
  text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS,
  dashboard: { max_files: 400, max_bytes: 4_194_304 } }));
process.stdout.write(
  `launch ledger: ${snapshot.protocols.length} protocols, ${rows.length} ranked ` +
  `(${B.accounting.watchlist} watchlist, ${B.accounting.offList} off-list, ${B.accounting.early} early), ` +
  `total implied $${Math.round(B.totalImplied).toLocaleString('en-US')}\n` +
  `launch ledger: wrote board.json, data.js, dashboard/, screenshots/ (${shots.length}) and dossier.json to ${out}\n`);
