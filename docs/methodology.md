# Methodology

This page explains where every number in the explorer comes from, so you can judge how far to trust it.
The short version: **prices and latency are measured, but your traffic is assumed.** The page estimates a bill and
a latency profile for traffic *you* describe. It does not predict what you will actually pay. Read
[limitations.md](limitations.md) for what the data cannot tell you.

## What is measured, what is assumed

| Input | Source |
|---|---|
| Model prices | Published OpenAI standard-tier prices, snapshot dated 2026-12-06 |
| Time to first token (TTFT) | Measured: 300 streaming requests per model |
| Tokens per second | Measured on the same requests, from completions of at least 100 tokens |
| Network hop | Measured: 50 sequential requests to the provider |
| Cache lookup time | Measured against a **local** cache on the author's machine |
| Requests per month, token counts, share routed to the small model | **You set these** |
| Cache hit rate | **Assumed.** A slider, not a measurement |
| Escalation rate (small answers rejected and re-run on the large model) | **Assumed.** Answer quality was not measured |
| Cache hosting cost ($50/month) | **Assumed** |

## How the data was collected

```
 prompts.jsonl            run_benchmarks.py                        benchmarks.json          browser
 300 synthetic   ──►  small model  (gpt-6-luna)  ─┐
 prompts              large model  (gpt-6-sol)   ─┼─►  percentiles + raw samples  ──►  calculator.ts  ──►  charts
 (short/med/long)     local semantic cache       ─┤     + prices + assumptions          (cost, latency,      and banner
                      network round trips        ─┘                                      break-even)
```

- **Prompts.** 300 synthetic, non-sensitive prompts generated deterministically by `benchmarker/generate_prompts.py`:
  120 short (about 22 to 31 tokens), 90 medium (about 96 to 119) and 90 long (about 1,000 to 2,400, median about 1,700).
  Token counts are approximate. Every request was capped at 300 output tokens.
- **Models.** `gpt-6-luna` (small) and `gpt-6-sol` (large) over the OpenAI chat completions API, streaming, with
  `reasoning_effort: none`. No thinking blocks were returned, so reasoning time and cost are not in the numbers.
- **Pacing.** The account's rate limits (10 requests a minute for the small model, 3 for the large) forced one request
  at a time, so every sample was taken **without load or queueing**. The two models were measured one after the other.
- **Where and when.** From one machine on a home internet connection (not a cloud region), 6 to 7 December 2026.
- **Cache tier.** A local Redis plus an in-memory cosine-similarity index with the `BAAI/bge-small-en-v1.5` embedding model and a
  0.90 similarity threshold, seeded with 74 entries. It is **not** a hosted vector database and does not use HNSW indexing.
  Lookups ran one at a time, and each lookup time includes embedding the query.
- **Network.** 50 sequential HTTP GET requests to the provider's base URL, to estimate one round trip.

### Measurement definitions

- **TTFT**: time from sending the request to the first streamed text token.
- **Tokens per second**: `(output_tokens - 1) / (time of last token - time of first token)`, using the token count the API reports.
  The p95 and p99 columns are the *slow tail*: the 5th and 1st percentile of throughput, because a slow request is the bad one.
- **Percentiles**: nearest-rank. With 300 samples, p99 is the 297th value; with 90 samples it is the 90th, effectively the slowest request.

## The cost model

```
Cost_total = C_infra + N * [ C_cache + (1 - h) * ( r * (C_small + p_fail * C_large) + (1 - r) * C_large ) ]
Baseline   = N * C_large
```

`N` is requests per month, `h` the cache hit rate, `r` the share of cache misses sent to the small model first, `p_fail` the
escalation rate, and `C_x = (input_tokens * input_price + output_tokens * output_price) / 1,000,000` for model `x`.

- An escalated request pays for the small attempt **and then** the large call.
- A cache hit costs only the lookup, which is $0 here because the cache is local and has no per-call fee.
- **Deviation from the original plan:** the lookup cost `C_cache` is charged on **every** request, not just hits, because the lookup
  runs before anyone knows whether it will hit. The two forms are identical while `C_cache` is $0.
- Not modelled: embedding fees for a hosted embedder, cache write cost, quality-check calls, prompt-caching or batch discounts,
  and differences in how the two models count tokens (one token count is used for both).

**Break-even volume** is `C_infra / (C_large - routed cost per request)`: the volume at which the savings repay the fixed
hosting cost. It is not the volume at which routing "starts to work". It is zero when there is no fixed cost, and undefined when
routing costs more per request than the baseline.

## The latency model

Latency is not calculated from a formula. It is **simulated**: 20,000 requests are drawn from the measured samples (with a fixed
seed, so a shared link always shows identical numbers), and the percentiles are read from the simulated results.

- **Baseline** request: `TTFT(large) + output_tokens / throughput(large)`.
- **Routed** request: cache lookup, plus one network hop, plus on a miss either a small-model attempt (and then a large call when
  escalated) or a large call.
- TTFT and throughput are drawn independently. The measured TTFT already includes the round trip to the provider, so no extra
  network is added to model calls. The measured network figure stands in for the one extra hop a routed request makes to a hosted
  cache or router.
- The prompt-length selector draws TTFT from only the short, medium or long samples. Throughput is not split, because it depends
  on output length and the long prompts produced very short answers (median 19 tokens).
- Why a simulation: the percentile of a mixture is **not** a weighted average of the percentiles of its parts. Averaging hides
  the slow mode created by escalated requests (they pay for two calls). An earlier version of this page averaged, and showed
  routing improving p99 when the simulated mix shows it getting worse.

## Worked example

The default scenario: 1,000,000 requests a month, 800 input and 300 output tokens, 30% cache hits, 60% of misses routed to the
small model, 10% of those escalated.

**Cost**

- Large model, per request: (800 x $2.00 + 300 x $10.00) / 1,000,000 = **$0.0046**
- Small model, per request: (800 x $0.10 + 300 x $0.50) / 1,000,000 = **$0.00023**
- Cost of a cache miss: 0.6 x ($0.00023 + 0.1 x $0.0046) + 0.4 x $0.0046 = **$0.002254**
- Routed, per request: $0 lookup + 0.7 x $0.002254 = **$0.0015778**
- Baseline: 1,000,000 x $0.0046 = **$4,600.00** a month
- Routed: $50.00 hosting + 1,000,000 x $0.0015778 = **$1,627.80** a month
- Saving: **$2,972.20** a month, about 65%
- Break-even: $50 / ($0.0046 - $0.0015778) = about **16,545 requests** a month

**Latency (simulated)**

| Percentile | Always large model | Routed + cached |
|---|---|---|
| p50 | 3,418 ms | 2,714 ms |
| p95 | 4,116 ms | 4,332 ms |
| p99 | 4,622 ms | 6,473 ms |

Routing is faster at the median and slower in the tail: the 10% of small-model answers that escalate wait for two calls. This is the
pattern the explorer exists to show. The figures above are checked by `src/engine/docs.test.ts`, so they fail the build if the data
or prices change and this page is not updated.

## Reproducing or replacing the data

See [running-the-benchmark.md](running-the-benchmark.md). The dataset is one file, `public/data/benchmarks.json`, whose fields
are typed in `src/engine/types.ts`. A schema test (`src/engine/benchmarksSchema.test.ts`) fails if a regenerated file has
unordered percentiles or missing samples.
