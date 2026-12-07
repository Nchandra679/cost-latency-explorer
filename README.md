# LLM Routing and Semantic Caching: Cost and Latency Explorer

Interactive, fully static explorer for the cost crossover and tail-latency trade-offs of model routing and semantic caching.
Every scenario is a shareable URL: `?vol=&in=&out=&cache=&split=&fail=`.

Project config, model, and phase gates live in `.ultron/project.md`.

## Run
    npm install
    npm run dev          # http://localhost:5173
    npm run lint && npm test && npm run build

## Data
`public/data/benchmarks.json` currently holds PLACEHOLDER numbers (flagged `meta.placeholder: true`, and the UI shows a warning).
To replace them with real telemetry:

    python3.12 -m venv .venv && .venv/bin/pip install -r benchmarker/cache_service/requirements.txt
    cp .env.example .env            # add OPENAI_API_KEY (or ANTHROPIC_API_KEY); .env is gitignored
    # benchmarker/pricing_config.json (default): small = gpt-6-luna, large = gpt-6-sol, OpenAI standard prices as of 2026-12-06 (re-check; set region).
    # For Claude add: --config benchmarker/pricing_config.anthropic.example.json (fill in prices first)
    python3.12 benchmarker/generate_prompts.py        # writes benchmarker/prompts.jsonl (300 synthetic prompts, free)
    benchmarker/cache_service/run.sh &                 # local Redis :6380 + cache service :8099
    .venv/bin/python benchmarker/cache_service/seed_cache.py && .venv/bin/python benchmarker/cache_service/cache_report.py
    export CACHE_LOOKUP_URL=http://127.0.0.1:8099/lookup
    set -a; . ./.env; set +a
    .venv/bin/python benchmarker/run_benchmarks.py --dry-run             # shows models + max spend
    .venv/bin/python benchmarker/run_benchmarks.py --limit 10 --yes   # pilot, cents; writes benchmarker/raw/pilot.json
    .venv/bin/python benchmarker/run_benchmarks.py --yes              # full run, spends real money

## Layout
- `src/engine/` pure TypeScript model (`calculator.ts`), URL sync (`urlState.ts`), presets
- `src/components/` controls, crossover banner, cost curve, latency chart, methodology drawer
- `benchmarker/` offline Python runner
