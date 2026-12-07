# Running the benchmark yourself

The explorer ships with baked data, so you only need this page to replace it with your own models, prices or machine. Re-running **spends
real money** on API calls and takes time: the December 2026 run was capped at about $1.29 and took roughly two hours,
mostly because the account allowed 3 requests a minute on the large model.

## Prerequisites

- Python 3.12 (what the runner was developed and tested on), Node 22 or newer
- Redis installed locally (`redis-server` on your path), used for the cache tier
- An API key for your provider, in a gitignored `.env`

```bash
python3.12 -m venv .venv
.venv/bin/pip install -r benchmarker/cache_service/requirements.txt
cp .env.example .env     # then add OPENAI_API_KEY (or ANTHROPIC_API_KEY); .env is gitignored
```

## 1. Choose models and prices

Edit `benchmarker/pricing_config.json`. The fields that matter:

| Field | Meaning |
|---|---|
| `pricing_as_of` | Date of the prices. Shown in the page. Refresh before every run |
| `region` | Where you measured from. Shown in the page. Be honest: a laptop is not a cloud region |
| `infra_monthly_usd` | Your assumed monthly cache hosting cost |
| `tiers.small` / `tiers.large` | `model`, `provider` (`openai` or `anthropic`), `base_url`, `api_key_env`, `input_per_1m`, `output_per_1m` in USD |
| `request_extra` | Extra request fields. Pin reasoning or thinking **off** so hidden reasoning does not distort latency and cost |
| `max_tokens_param` | The provider's name for the output cap (`max_completion_tokens` for OpenAI) |
| `rpm`, `concurrency` | Your account's requests-per-minute limit and how many requests may run at once. Keep `concurrency` at 1 for uncontended samples |
| `tiers.cache.per_request_usd` | Per-lookup fee, if your embedding step is billed. 0 for a local cache |
| `prompts.count`, `max_output_tokens` | Samples per model and the output cap |

To use Claude models, copy `benchmarker/pricing_config.anthropic.example.json`, fill in the model IDs and prices (they are
placeholders), and pass `--config` to the runner.

## 2. Generate prompts and start the cache

```bash
python3.12 benchmarker/generate_prompts.py          # 300 synthetic prompts, deterministic, free
benchmarker/cache_service/run.sh &                  # local Redis on :6380 and the cache service on :8099
.venv/bin/python benchmarker/cache_service/seed_cache.py
.venv/bin/python benchmarker/cache_service/cache_report.py
```

`cache_report.py` shows how often each kind of prompt hit the cache. Check it before trusting the cache tier: the long prompts
are known to match too easily (see [limitations](limitations.md)).

## 3. Dry run, pilot, then the full run

```bash
export CACHE_LOOKUP_URL=http://127.0.0.1:8099/lookup
set -a; . ./.env; set +a
.venv/bin/python benchmarker/run_benchmarks.py --dry-run          # shows the models and the maximum spend; sends nothing
.venv/bin/python benchmarker/run_benchmarks.py --limit 10 --yes   # pilot: cents; writes benchmarker/raw/pilot.json only
.venv/bin/python benchmarker/run_benchmarks.py --yes              # full run: spends real money
```

- Nothing is sent without `--yes`. The pilot never overwrites the public dataset.
- Rate-limit responses are retried with the provider's suggested delay. An exhausted quota (`insufficient_quota`) is not retried.
- After each model the runner saves `benchmarker/raw/samples-full.json` and `partial-full.json`. These raw files are gitignored
  and stay on your machine.
- The full run writes `public/data/benchmarks.json`, including the per-prompt-length split and the samples the simulation uses.

To rebuild those derived fields from saved raw samples without calling any API:

```bash
.venv/bin/python benchmarker/bake_from_samples.py
```

## 4. Before you publish new data

- [ ] The run reported `thinking blocks seen: 0`, or you disclosed the reasoning setting.
- [ ] `pricing_as_of`, `region` and `infra_monthly_usd` are correct.
- [ ] `benchmarker/cache_service/cache_report.py` looks sane for your prompts.
- [ ] `npm test` passes. This validates the data shape and **fails if `docs/methodology.md` no longer matches the new numbers**: update
      its worked example when that happens.
- [ ] Update the model names and date wherever the README and [limitations](limitations.md) mention them.
- [ ] Stop the cache service afterwards: `pkill -f "uvicorn --factory benchmarker"; redis-cli -p 6380 shutdown nosave`.

## Tests and CI

```bash
npm run lint && npm test && npm run build        # web app, engine and data schema
.venv/bin/python -m pytest -q benchmarker/tests  # runner, prompt generator, cache service
```

GitHub Actions runs both sets on every pull request. The Python tests use a hash-based stand-in for the embedding model, so they
need no model download.
