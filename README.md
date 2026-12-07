# Routing and semantic caching: a cost and latency explorer

An interactive, fully static page that estimates what routing requests between a small and a large language model, and caching
repeated questions, would do to your bill and your latency. It combines **real prices and a latency snapshot of two OpenAI models**
(`gpt-6-luna` and `gpt-6-sol`) with **traffic assumptions you set**. It estimates; it does not predict your bill.

**Live: https://cost-latency-explorer.pages.dev**. Or run it locally (below).

Example scenarios, as shareable links:

- [Routing saves money but is slower in the tail](https://cost-latency-explorer.pages.dev/?vol=1000000&in=800&out=300&cache=40&split=70&fail=10): the median gets faster, p99 gets slower
- [Cheaper but slower at the median](https://cost-latency-explorer.pages.dev/?vol=1000000&in=800&out=300&cache=0&split=90&fail=50): half of the small model's answers are re-run on the large one
- [Costs more than it saves](https://cost-latency-explorer.pages.dev/?vol=10000&in=500&out=200&cache=10&split=60&fail=10): at low volume the fixed hosting cost dominates

## What it shows

- Monthly cost against request volume, with your volume and the break-even point marked
- Where the routed bill goes: small-model attempts, re-runs on the large model, direct large calls, cache lookups, hosting
- p50, p95 and p99 latency against always using the large model, simulated from measured samples
- Six illustrative scenarios, including ones where routing loses money or is slower at the median

Every scenario is a shareable URL: `?vol=&in=&out=&cache=&split=&fail=&len=`
(requests a month, input tokens, output tokens, cache hit %, % routed to the small model, escalation %, and
`all|short|medium|long` prompt length for latency).

## How much to trust it

- **The savings are mostly the price list.** The small model costs 5% of the large one per token, so routing saves money until
  almost every small-model answer is rejected. Whether the small model is *good enough* for your requests is not measured.
- **Latency is a best case.** Measured from one home connection, one request at a time, no load. The median is solid; the
  p95 and p99 tail rests on 300 samples and is uncertain (the large model's p99 TTFT is 1,690 ms, with a 95% interval of 1,414 to 1,906).
- **The cache is local.** Its hit rate is a slider, and its lookup time is measured against a Redis instance on the author's machine,
  not a hosted vector database.
- In the default scenario routing is faster at the median and **slower at p99**, because escalated requests wait for two calls.

Read [docs/limitations.md](docs/limitations.md) before using a number from this page.

## Documentation

| Page | For |
|---|---|
| [docs/methodology.md](docs/methodology.md) | How every number is made, the cost and latency models, and a worked example you can check by hand |
| [docs/limitations.md](docs/limitations.md) | What the data cannot tell you |
| [docs/running-the-benchmark.md](docs/running-the-benchmark.md) | Re-collecting the data with your own models, prices and machine |

## Run it

```bash
npm install
npm run dev                          # http://localhost:5173
npm run lint && npm test && npm run build
```

Python tests for the benchmarker: `.venv/bin/python -m pytest -q benchmarker/tests` (set up the virtual environment as described in
[running-the-benchmark.md](docs/running-the-benchmark.md)).

## Layout

- `src/engine/`: pure TypeScript model (`calculator.ts`), URL state (`urlState.ts`), presets
- `src/components/`: controls, banner, cost chart, cost breakdown, latency chart, methodology drawer
- `public/data/benchmarks.json`: the baked dataset the page reads. Nothing is fetched from an API at runtime
- `benchmarker/`: the offline Python runner, local cache service and synthetic prompt generator
- `docs/`: documentation

## Notes

This project is independent and is not affiliated with or endorsed by OpenAI. Model names say what was measured. Prices are a
snapshot of the standard tier dated 2026-12-06: check the provider's pricing page.

Released under the [MIT License](LICENSE).
