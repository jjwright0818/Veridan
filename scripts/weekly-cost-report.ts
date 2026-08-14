// Real weekly operating-cost report, built from actual logged usage (no
// estimates) — run by hand via `npx tsx scripts/weekly-cost-report.ts`.
// No UI, no route: this is a founder-run reporting tool, same posture as
// delete-student-data.ts and create-organization.ts (no web surface for
// admin/ops scripts in this codebase).
//
// Reads every row of `llm_usage` (supabase/migrations/0009_llm_usage.sql
// — one row per outbound model call: call_site, provider, model,
// session_id, input/output/cache-read/cache-creation token counts,
// created_at) and turns it into a real dollar report using this
// codebase's OWN documented per-model pricing, not invented numbers.
//
// ── Where every price below comes from ──────────────────────────────
// Nothing in src/ declares a pricing constant (checked: grepped
// src/lib/llm/*.ts, AUDIT.md, and every migration — none exist). The
// real dollar figures live in prose, in claude/implementation.md's
// living log and in code comments, and are transcribed here verbatim:
//
//   - claude-sonnet-5:        $3/$15 per MTok in/out (list); $2/$10
//     intro rate "through 2026-08-31" (implementation.md Step 3.7,
//     AUDIT.md §6). Modeled here as intro pricing for created_at on or
//     before 2026-08-31, list pricing after.
//   - claude-haiku-4-5:       $1/$5 per MTok in/out, no historical
//     change documented (implementation.md Step 3.7, AUDIT.md §6).
//   - gpt-5.4-mini:           $0.75/$4.50 per MTok in/out
//     (implementation.md Step 2.2 update: "$4.50/M vs $0.75/M"). No
//     price-cut ever mentioned for this model.
//   - gpt-5.6-terra (GA):     $2.50/$15 per MTok in/out, "same
//     per-M-token price as gpt-5.4" (implementation.md Step 3.4).
//   - gpt-5.6-luna (GA):      $1/$6 per MTok in/out (implementation.md
//     Step 3.6).
//   - gpt-5.6-terra / -luna price cut: openai.ts's top-of-file comment
//     and route.ts (~line 74) both state OpenAI cut Luna 80% and Terra
//     20% on 2026-07-30, without restating the resulting dollar
//     figures. This script DERIVES the post-cut rate by applying that
//     documented percentage to the GA price above (not a separate
//     invented number): Terra -> $2.50*0.8=$2.00 in, $15*0.8=$12.00
//     out; Luna -> $1*0.2=$0.20 in, $6*0.2=$1.20 out. Flagged in the
//     report output as DERIVED, distinct from the verbatim-sourced
//     rates above. Assumes the cut applied equally to input and output
//     (not stated either way) and took effect at 2026-07-30T00:00Z
//     (no time-of-day given).
//   - text-embedding-3-small: NO price found anywhere in this
//     codebase's source, comments, or claude/ docs. Per the standing
//     instruction not to invent prices, this model's tokens are counted
//     and shown but intentionally left OUT of every dollar total,
//     clearly labeled below rather than silently assumed to be free.
//
// ── Cache tokens ─────────────────────────────────────────────────────
// implementation.md (Step 3.9, multi-turn caching writeup) states
// Anthropic's cache_control breakpoint reuses the cached prefix "at
// ~10% cost" — that specific discount is applied to Anthropic
// cache_read_tokens here (10% of that model's input rate). No cache
// discount/premium percentage is documented anywhere in this codebase
// for OpenAI's cache_read_tokens, or for cache_creation_tokens on
// either provider (openai.ts's toUsage even notes OpenAI's
// cache_write_tokens field isn't in the SDK's own types yet — it's
// newly discovered, not benchmarked). Rather than invent a multiplier,
// those token counts are billed at the plain input rate — a
// conservative simplification that may modestly OVERSTATE real spend
// wherever OpenAI cache reads are heavy (they are: gpt-5.6-luna's
// cache_read_tokens is ~40% of its total prompt-side volume in the real
// data this script was verified against). Called out again in the
// printed report, not just here.
//
// ── Tiers ────────────────────────────────────────────────────────────
// "Cheap" / "expensive" mirrors this app's own explicit split (see
// openai.ts's MODEL/WALKTHROUGH_TURN_MODEL comments and
// claude/implementation.md Step 3.8): claude-sonnet-5 and gpt-5.6-terra
// are the strong/expensive tier (walkthrough generation + escalation,
// or general chat pre-migration); claude-haiku-4-5 and gpt-5.6-luna are
// the cheap/delivery tier. gpt-5.4-mini and text-embedding-3-small are
// ingestion, not chat, and are broken out as their own bucket rather
// than force-fit into cheap/expensive.
//
// Usage:
//   npx tsx scripts/weekly-cost-report.ts

process.loadEnvFile('.env');

import { createAdminClient } from '../src/lib/db/admin';

interface UsageRow {
  provider: 'anthropic' | 'openai';
  model: string;
  call_site: string;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_creation_tokens: number;
  created_at: string;
}

type Tier = 'expensive' | 'cheap' | 'ingestion';

interface RateAt {
  inPerMTok: number;
  outPerMTok: number;
  cacheReadMultiplier: number; // applied to inPerMTok for cache_read_tokens
  priced: boolean; // false => no source found; tokens counted, cost excluded
  derived: boolean; // true => computed from a documented % off a sourced GA price, not a verbatim figure
}

const SONNET_5_INTRO_CUTOFF = Date.parse('2026-09-01T00:00:00Z'); // intro rate holds "through 2026-08-31"
const OPENAI_CUT_DATE = Date.parse('2026-07-30T00:00:00Z');

function rateFor(model: string, createdAtMs: number): RateAt {
  switch (model) {
    case 'claude-sonnet-5':
      return createdAtMs < SONNET_5_INTRO_CUTOFF
        ? { inPerMTok: 2, outPerMTok: 10, cacheReadMultiplier: 0.1, priced: true, derived: false } // intro
        : { inPerMTok: 3, outPerMTok: 15, cacheReadMultiplier: 0.1, priced: true, derived: false }; // list
    case 'claude-haiku-4-5':
      return { inPerMTok: 1, outPerMTok: 5, cacheReadMultiplier: 0.1, priced: true, derived: false };
    case 'gpt-5.4-mini':
      return { inPerMTok: 0.75, outPerMTok: 4.5, cacheReadMultiplier: 1, priced: true, derived: false };
    case 'gpt-5.6-terra':
      return createdAtMs < OPENAI_CUT_DATE
        ? { inPerMTok: 2.5, outPerMTok: 15, cacheReadMultiplier: 1, priced: true, derived: false } // GA
        : { inPerMTok: 2.0, outPerMTok: 12.0, cacheReadMultiplier: 1, priced: true, derived: true }; // GA * 0.8
    case 'gpt-5.6-luna':
      return createdAtMs < OPENAI_CUT_DATE
        ? { inPerMTok: 1, outPerMTok: 6, cacheReadMultiplier: 1, priced: true, derived: false } // GA
        : { inPerMTok: 0.2, outPerMTok: 1.2, cacheReadMultiplier: 1, priced: true, derived: true }; // GA * 0.2
    case 'text-embedding-3-small':
      return { inPerMTok: 0, outPerMTok: 0, cacheReadMultiplier: 1, priced: false, derived: false };
    default:
      // Unrecognized model — never silently price at $0 or guess; surface it.
      return { inPerMTok: 0, outPerMTok: 0, cacheReadMultiplier: 1, priced: false, derived: false };
  }
}

function tierFor(model: string): Tier {
  switch (model) {
    case 'claude-sonnet-5':
    case 'gpt-5.6-terra':
      return 'expensive';
    case 'claude-haiku-4-5':
    case 'gpt-5.6-luna':
      return 'cheap';
    default:
      return 'ingestion';
  }
}

interface RowCost {
  dollars: number;
  priced: boolean;
}

function costOf(row: UsageRow): RowCost {
  const rate = rateFor(row.model, Date.parse(row.created_at));
  if (!rate.priced) return { dollars: 0, priced: false };
  const dollars =
    (row.input_tokens * rate.inPerMTok) / 1_000_000 +
    (row.output_tokens * rate.outPerMTok) / 1_000_000 +
    (row.cache_read_tokens * rate.inPerMTok * rate.cacheReadMultiplier) / 1_000_000 +
    (row.cache_creation_tokens * rate.inPerMTok) / 1_000_000;
  return { dollars, priced: true };
}

async function fetchAllUsage(): Promise<UsageRow[]> {
  const db = createAdminClient();
  const pageSize = 1000;
  const rows: UsageRow[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await db
      .from('llm_usage')
      .select('provider, model, call_site, input_tokens, output_tokens, cache_read_tokens, cache_creation_tokens, created_at')
      .order('created_at', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw new Error(`llm_usage query failed: ${error.message}`);
    rows.push(...((data ?? []) as UsageRow[]));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

// Monday 00:00 UTC of the week containing `d`.
function weekStart(d: Date): Date {
  const day = d.getUTCDay(); // 0=Sun..6=Sat
  const diff = (day + 6) % 7; // days since Monday
  const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  start.setUTCDate(start.getUTCDate() - diff);
  return start;
}

function fmtDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function fmtUSD(n: number): string {
  return `$${n.toFixed(2)}`;
}

function fmtUSD4(n: number): string {
  return `$${n.toFixed(4)}`;
}

// 2 decimals normally; drops to 4 decimals for sub-cent amounts so a
// real, nonzero spend never gets swallowed by rounding to "$0.00".
function fmtUSDSmart(n: number): string {
  return n > 0 && n < 0.01 ? fmtUSD4(n) : fmtUSD(n);
}

function fmtInt(n: number): string {
  return n.toLocaleString('en-US');
}

function printTable(headers: string[], rows: string[][], aligns: ('l' | 'r')[]): void {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length)));
  const pad = (s: string, w: number, align: 'l' | 'r') => (align === 'r' ? s.padStart(w) : s.padEnd(w));
  const line = (cols: string[]) => '  ' + cols.map((c, i) => pad(c, widths[i], aligns[i])).join('   ');
  console.log(line(headers));
  console.log('  ' + widths.map((w) => '-'.repeat(w)).join('---'));
  for (const r of rows) console.log(line(r));
}

async function main() {
  console.log('\n=== Veridan — Weekly LLM Operating Cost Report ===');
  console.log(`Generated: ${new Date().toISOString()}\n`);

  const rows = await fetchAllUsage();
  if (rows.length === 0) {
    console.log('No rows in llm_usage yet — nothing to report.');
    return;
  }

  const firstDate = new Date(Date.parse(rows[0].created_at));
  const lastDate = new Date(Date.parse(rows[rows.length - 1].created_at));
  const spanDays = Math.max(1, Math.round((lastDate.getTime() - firstDate.getTime()) / 86_400_000) + 1);

  console.log(`Data window:   ${rows[0].created_at}  ->  ${rows[rows.length - 1].created_at}`);
  console.log(`Calendar span: ${spanDays} day(s)`);
  console.log(`Total calls logged: ${fmtInt(rows.length)}\n`);

  // ── Pricing table actually used ──────────────────────────────────
  const pricingRows: string[][] = [];
  const modelsSeen = [...new Set(rows.map((r) => r.model))].sort();
  for (const model of modelsSeen) {
    // Show every distinct rate this model actually took across the data window.
    const seenRates = new Map<string, RateAt>();
    for (const r of rows.filter((r) => r.model === model)) {
      const rate = rateFor(model, Date.parse(r.created_at));
      const key = `${rate.inPerMTok}|${rate.outPerMTok}`;
      seenRates.set(key, rate);
    }
    for (const rate of seenRates.values()) {
      pricingRows.push([
        model,
        rate.priced ? `$${rate.inPerMTok}/MTok` : 'UNPRICED',
        rate.priced ? `$${rate.outPerMTok}/MTok` : 'UNPRICED',
        rate.priced ? `${(rate.cacheReadMultiplier * 100).toFixed(0)}%` : '-',
        rate.priced ? (rate.derived ? 'derived (see header comment)' : 'sourced verbatim') : 'no source found — excluded from $ totals',
      ]);
    }
  }
  console.log('--- Pricing applied (source: claude/implementation.md + code comments; see script header) ---');
  printTable(['model', 'input', 'output', 'cache-read %', 'source'], pricingRows, ['l', 'r', 'r', 'r', 'l']);
  console.log();

  // ── Per-row cost + bucketing ─────────────────────────────────────
  let totalPriced = 0;
  let totalUnpricedTokens = 0;
  const perModel = new Map<string, { in: number; out: number; cr: number; cc: number; calls: number; dollars: number; priced: boolean }>();
  const perWeek = new Map<string, { cheap: number; expensive: number; ingestion: number; cheapTok: number; expensiveTok: number; ingestionTok: number }>();

  for (const row of rows) {
    const { dollars, priced } = costOf(row);
    if (priced) totalPriced += dollars;
    else totalUnpricedTokens += row.input_tokens + row.output_tokens + row.cache_read_tokens + row.cache_creation_tokens;

    const m = perModel.get(row.model) ?? { in: 0, out: 0, cr: 0, cc: 0, calls: 0, dollars: 0, priced };
    m.in += row.input_tokens;
    m.out += row.output_tokens;
    m.cr += row.cache_read_tokens;
    m.cc += row.cache_creation_tokens;
    m.calls += 1;
    m.dollars += dollars;
    perModel.set(row.model, m);

    const wk = fmtDate(weekStart(new Date(Date.parse(row.created_at))));
    const w = perWeek.get(wk) ?? { cheap: 0, expensive: 0, ingestion: 0, cheapTok: 0, expensiveTok: 0, ingestionTok: 0 };
    const tier = tierFor(row.model);
    const tokTotal = row.input_tokens + row.output_tokens + row.cache_read_tokens + row.cache_creation_tokens;
    if (tier === 'cheap') {
      w.cheap += dollars;
      w.cheapTok += tokTotal;
    } else if (tier === 'expensive') {
      w.expensive += dollars;
      w.expensiveTok += tokTotal;
    } else {
      w.ingestion += dollars;
      w.ingestionTok += tokTotal;
    }
    perWeek.set(wk, w);
  }

  // ── Total spend to date ──────────────────────────────────────────
  console.log('--- Total spend to date ---');
  console.log(`  Priced spend (all models with a sourced rate): ${fmtUSD(totalPriced)}`);
  if (totalUnpricedTokens > 0) {
    console.log(
      `  Unpriced tokens (text-embedding-3-small — no rate found in this codebase): ${fmtInt(totalUnpricedTokens)} tokens, NOT included above.`
    );
  }
  console.log();

  // ── Per-model breakdown ──────────────────────────────────────────
  console.log('--- Per-model breakdown ---');
  const modelRows = [...perModel.entries()]
    .sort((a, b) => b[1].dollars - a[1].dollars)
    .map(([model, m]) => [
      model,
      tierFor(model),
      fmtInt(m.calls),
      fmtInt(m.in),
      fmtInt(m.out),
      fmtInt(m.cr),
      fmtInt(m.cc),
      m.priced ? fmtUSDSmart(m.dollars) : 'unpriced',
    ]);
  printTable(
    ['model', 'tier', 'calls', 'input tok', 'output tok', 'cache-read tok', 'cache-write tok', 'cost'],
    modelRows,
    ['l', 'l', 'r', 'r', 'r', 'r', 'r', 'r']
  );
  console.log();

  // ── Week-by-week breakdown ────────────────────────────────────────
  console.log('--- Week-by-week breakdown (Mon-Sun, UTC) ---');
  const weekKeys = [...perWeek.keys()].sort();
  const weekRows = weekKeys.map((wk) => {
    const w = perWeek.get(wk)!;
    const start = new Date(Date.parse(wk + 'T00:00:00Z'));
    const end = new Date(start.getTime() + 6 * 86_400_000);
    const total = w.cheap + w.expensive + w.ingestion;
    return [
      `${fmtDate(start)} .. ${fmtDate(end)}`,
      fmtInt(w.cheapTok),
      fmtUSD4(w.cheap),
      fmtInt(w.expensiveTok),
      fmtUSD4(w.expensive),
      fmtInt(w.ingestionTok),
      fmtUSD4(w.ingestion),
      fmtUSD(total),
    ];
  });
  printTable(
    ['week', 'cheap tok', 'cheap $', 'expensive tok', 'expensive $', 'ingestion tok', 'ingestion $', 'week total'],
    weekRows,
    ['l', 'r', 'r', 'r', 'r', 'r', 'r', 'r']
  );
  console.log();

  // ── Average run rate ──────────────────────────────────────────────
  const avgDaily = totalPriced / spanDays;
  const avgWeekly = avgDaily * 7;
  console.log('--- Average run rate (priced spend only, over the full logged window) ---');
  console.log(`  Window: ${spanDays} calendar day(s), ${rows[0].created_at.slice(0, 10)} to ${rows[rows.length - 1].created_at.slice(0, 10)}`);
  console.log(`  Average daily spend:  ${fmtUSD4(avgDaily)}`);
  console.log(`  Average weekly spend: ${fmtUSD4(avgWeekly)}`);
  console.log('  (Multiply avg daily/weekly by however many days/weeks matter to you for a projection —');
  console.log('   this script reports the real historical rate only, not a guessed future date.)\n');

  console.log('Notes:');
  console.log('  - text-embedding-3-small tokens are counted but excluded from every dollar figure above');
  console.log('    (no pricing for it found anywhere in this codebase — see script header).');
  console.log('  - gpt-5.6-terra/-luna post-2026-07-30 rates are DERIVED (GA price x documented % cut),');
  console.log('    not a verbatim-sourced figure — see script header for the exact derivation.');
  console.log('  - cache_read_tokens get the documented ~10% rate ONLY for Anthropic models; OpenAI');
  console.log('    cache_read_tokens and all cache_creation_tokens are billed at the plain input rate');
  console.log('    (no discount/premium documented anywhere in this codebase for those), which likely');
  console.log('    modestly OVERSTATES real spend on cache-heavy OpenAI usage.\n');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
