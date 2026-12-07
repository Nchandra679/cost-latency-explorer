# Project config: Interactive Cost & Latency Benchmark Explorer

Source: "Interactive Cost & Latency Benchmark Explorer — Implementation Roadmap" (PDF).
Items marked (assumed) are not in the roadmap and were chosen as standard defaults. Confirm or change them.

## What it is
A browser sandbox for an LLM routing + semantic caching simulator. Users adjust traffic volume, token payloads,
cache hit rate, and routing split to see cost crossover curves and P50/P95/P99 latency.
Real telemetry is collected once offline and baked into static JSON. The site is fully client-side:
no backend, no inference at runtime, zero ongoing cost.

## Stack
- Offline runner: Python, `asyncio` + `httpx`
- Client: React + TypeScript + Vite + Tailwind + Recharts
- Hosting: Cloudflare Pages or Vercel (GitHub Pages also acceptable), static only

## Layout
```
cost-latency-explorer/
├── benchmarker/
│   ├── run_benchmarks.py       # run once locally; measures TTFT, TPS, P50/P95/P99
│   └── pricing_config.json     # per-1M-token and infra rates
├── public/data/benchmarks.json # baked output consumed by the UI
└── src/
    ├── engine/calculator.ts    # pure functions: cost, latency, crossover solver
    ├── engine/urlState.ts      # two-way sync of sliders <-> URL query params
    ├── components/ControlPanel.tsx        # sliders: volume, tokens, cache hit %, routing split
    ├── components/CrossoverBanner.tsx     # callout at inflection points
    ├── components/CostCurveChart.tsx      # multi-line, 10k to 10M requests
    ├── components/LatencyDistChart.tsx    # P50 vs P95 vs P99
    └── App.tsx
```

## Commands
- install: `npm install` and, for the runner and cache service, `python3.12 -m venv .venv && .venv/bin/pip install -r benchmarker/cache_service/requirements.txt` (needs Python 3.10+; system python3 is 3.9)
- build: `npm run build`
- lint: `npm run lint` (ESLint) and `npx tsc --noEmit` (assumed)
- test: `npx vitest run` (assumed Vitest)
- test (single file): `npx vitest run src/engine/calculator.test.ts`
- coverage: `npx vitest run --coverage`
- audit (deps): `npm audit` and `.venv/bin/pip-audit`
- run locally: `npm run dev`
- python tests: `.venv/bin/python -m pytest benchmarker/tests -q`
- regenerate prompts (deterministic, free): `python3.12 benchmarker/generate_prompts.py`
- local cache tier: `benchmarker/cache_service/run.sh` (Redis on :6380 + service on :8099), then `.venv/bin/python benchmarker/cache_service/seed_cache.py` and `cache_report.py`; stop with `redis-cli -p 6380 shutdown nosave`
- generate telemetry (spends money, needs API keys). Each tier has a `provider` (`openai` or `anthropic`) in the config; `--config benchmarker/pricing_config.anthropic.example.json` switches to Claude (fill in prices first).
  - estimate: `.venv/bin/python benchmarker/run_benchmarks.py --dry-run` (prints models and an upper-bound spend)
  - pilot (writes `benchmarker/raw/pilot.json`, never the public file): `... --limit 20 --yes`
  - full run: `... --yes`. Always get the user's approval before any `--yes`.
- preview production build: `npm run preview`

## Core model (calculator.ts must match this exactly)
- Cost_total = C_infra + N × [ C_cache + (1−h)·( r·(C_small + p_fail·C_large) + (1−r)·C_large ) ]
  (Deviation from the roadmap, which had h·C_cache: the lookup runs on every request, so C_cache applies to all N.)
  N = monthly requests, h = cache hit rate, r = share routed to small model, p_fail = escalation/retry rate,
  C_infra = fixed cache hosting cost.
- Baseline for comparison: Naive = 100% Frontier model.
- Latency: per-request simulation from measured samples (20,000 seeded draws), percentiles read from the simulated mix.
  naive = TTFT_large + out/TPS_large; routed = lookup + one network hop + (miss path: small attempt, plus large after it when escalated).
  Measured TTFT already includes the client-to-provider round trip. Falls back to a weighted blend when raw samples are absent.
- Crossover solver: analytical or binary search; returns the volume/hit-rate where routed+cached beats naive.

## Phases and done criteria (use as verify gates)
1. Telemetry & data (2-3 hrs): 200-500 sample prompts across 3 tiers (Small/Fast, Frontier/Reasoning, Vector/Redis cache lookup).
   Done: valid `benchmarks.json` with real P50/P95/P99 and current token pricing.
2. Calculation engine (2 hrs): Naive, Routed+Cached (with validation fallback penalty), crossover solver.
   Done: unit tests pass for 0% cache hit, 100% cache hit, and high small-model retry rate.
3. Interactive UI & URL sync (4-5 hrs): sliders, charts, banner, `?vol=...&cache=...&split=...`.
   Done: dragging any slider updates charts smoothly; pasting a copied URL restores the exact scenario.
4. Polish & launch prep (2 hrs): 3 presets (Early Startup MVP, High-Volume RAG Support, Complex Agentic Workflow),
   static deploy, 45-second screen capture.
   Done: live HTTPS URL verified on desktop and mobile; video demo ready.

## Test priorities
- `calculator.ts` is pure: unit test exhaustively (edge cases above, plus r=0, r=1, p_fail=0, p_fail=1, N=0, no-crossover case).
- `urlState.ts`: round-trip test (state -> URL -> state), defaults for missing/invalid params, clamping of out-of-range values.
- Schema check: validate `benchmarks.json` shape (tiers, percentiles, pricing, metadata) in a test so a bad regeneration fails CI.
- UI: smoke test that presets load and charts render; no e2e needed for v1 (assumed).

## Environments
- local: `npm run dev`
- preview: Cloudflare Pages / Vercel preview deploy per branch or PR (assumed)
- production: Cloudflare Pages / Vercel from `main`; static HTTPS site. Requires explicit approval before promoting.
  Health check: page loads, `/data/benchmarks.json` returns 200, a seeded scenario URL restores state.

## Cache tier measurements (bge-small-en-v1.5, threshold 0.90, local Redis + in-memory cosine)
- Lookup latency is dominated by embedding and grows with prompt length: median about 7 ms short, 18 ms medium, 130 ms long (Intel Mac CPU, x86_64). Re-measure in the final run; do not reuse these numbers as the dataset.
- Hit/miss labels are reliable for short and medium prompts (paraphrase 100% hit, novel 3-4%). They are NOT for the long RAG prompts: synthetic documents share sentence templates, so novel long prompts also hit (~78%). The UI's cache hit rate is a slider, so this only affects the cache-quality report, not the latency data.
- Not RediSearch/HNSW: say so in the methodology drawer.

## Models (as shipped)
- Provider: OpenAI (`OPENAI_API_KEY`), chat completions streaming with `stream_options.include_usage` for exact token counts.
- Small: `gpt-6-luna` ($0.10 in / $0.50 out per MTok). Large: `gpt-6-sol` ($2.00 in / $10.00 out). Standard-tier prices from
  OpenAI's pricing page, as of 2026-12-06. Re-check before any re-run and before launch.
- Reasoning is pinned off (`reasoning_effort: none`) so hidden reasoning tokens do not distort latency or cost. The full run saw
  0 thinking blocks on both tiers. Any re-run must show "thinking blocks seen: 0", or the setting must be disclosed.
- Account rate limits forced `rpm` 10 (small) and 3 (large) with concurrency 1, so samples are unloaded best-case.
- Anthropic is still supported through `benchmarker/pricing_config.anthropic.example.json` (model IDs and prices are placeholders
  to fill in and verify).
- Pilot first: `--limit 10 --yes` (writes `benchmarker/raw/pilot.json`, never the public dataset). Full run only with explicit approval.
- Full documentation lives in `docs/`; keep this file as internal configuration, not public documentation.

## Secrets and data handling
- The benchmarker needs provider API keys and possibly a Redis URL. Read from environment variables only. Never commit keys,
  `.env`, or raw prompts/responses that could contain sensitive data.
- The client ships no secrets. `benchmarks.json` and `pricing_config.json` are public, so keep them to aggregates and published prices.
- Re-running the benchmarker spends real money on API calls. Confirm before running it.

## Credibility guardrails (required in the UI)
- Methodology drawer (collapsible modal) documenting prompt lengths, cloud regions, sample sizes, model names/versions, and collection date
  behind `benchmarks.json`.
- Pricing and benchmark date shown in the UI; refresh `pricing_config.json` before launch.

## Release
- No semver releases planned. Ship = deploy from `main`. (assumed)
- version files: `package.json` (optional)
- changelog: none for v1
- tag format: optional `v<semver>` after launch

## Launch checklist (maps to the `release` / `deploy` skills)
- 45-second screen capture: drag volume and cache-hit sliders low to high, show the cost-curve intersection and the P99 drop.
- Problem-first post: lead with an empirical finding (e.g. a 20% retry rate on a small model erodes margin on long-context prompts).
- 2-3 seeded scenario URLs in the opening comment, e.g. where semantic caching stops saving money on short prompts.

## Conventions
- branch naming: `feat/<slug>`, `fix/<slug>`, `chore/<slug>` (assumed)
- commit style: imperative subject, body explains why (assumed)
- engine code stays framework-free (no React imports in `src/engine/`)
- all UI state derives from URL state; no hidden state that a shared link can't reproduce
