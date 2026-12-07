# Limitations

What this explorer cannot tell you. This is the canonical list: the in-app methodology drawer summarizes it,
and the [methodology](methodology.md) page explains how the numbers are made.

## Read this first

1. **It is a model of your traffic, not a measurement of it.** The cache hit rate, the share you route to the small model and the
   escalation rate are sliders. The headline saving is almost entirely a function of those three numbers and of the price gap
   between the two models.
2. **The savings are mostly the price list.** The small model costs exactly 5% of the large model per token, for input and
   output alike. Routing saves money until the escalation rate approaches 95%, whatever the prompt length. The benchmark
   confirms what the models cost and how fast they answered. It does not show that a small model can handle your requests.
3. **Answer quality is not measured.** Nothing here checks whether the small model's answers, or a cached answer returned at a 0.90
   similarity threshold, are good enough. Quality loss from routing or from a wrong cache hit is not in any number on the page.

## About the latency numbers

- **One machine, one connection, unloaded.** Collected from a home internet connection, one request at a time, because the
  account's rate limits (10 and 3 requests a minute) allowed nothing more. There is no queueing, contention, time-of-day variation
  or rate-limit retry tail. Real latency under load will be higher, especially in the tail.
- **Small samples.** There are 300 samples per model. Median time to first token is solid (about +/-3%). Tail percentiles are not:

  | Metric | Value | 95% bootstrap interval |
  |---|---|---|
  | Small model TTFT p95 | 860 ms | 806 to 969 ms |
  | Small model TTFT p99 | 1,134 ms | 976 to 1,788 ms |
  | Large model TTFT p95 | 1,224 ms | 1,132 to 1,365 ms |
  | Large model TTFT p99 | 1,690 ms | 1,414 to 1,906 ms |

  Split by prompt length there are only 90 to 120 samples per group, so a group's p99 is effectively its single slowest
  request. Do not read differences between prompt-length groups in the tail. A reliable tail estimate would need roughly 1,000
  samples per model.
- **Prompt length barely matters in this data.** Median TTFT is about the same for 27-token and 1,700-token prompts. Beyond
  about 2,400 input tokens it was not measured.
- **Output length is extrapolated beyond 300 tokens.** Throughput comes from completions of 100 to 300 tokens, and the page applies it
  to whatever output length you pick. The page warns when you go past the measured range. Throughput is not split by prompt
  length because the long prompts produced very short answers (median 19 tokens).
- **Reasoning is off.** Both models ran with `reasoning_effort: none`. A reasoning-enabled large model would be slower and costlier.
- **Network is a stand-in.** The ~70 ms figure is a round trip from a home connection to the provider, used as the cost of one extra hop
  to a hosted cache or router. It is not a measurement of any real deployment.

## About the cache

- **Local, not hosted.** The cache is Redis plus a brute-force cosine search on the author's machine, with a local embedding model. A hosted
  vector database adds a network hop and behaves differently under load. Its lookup latency (p50 about 17 ms, p99 about 129 ms)
  should be read as a floor.
- **The hit rate is not measured.** The benchmark measures lookup speed. How often real traffic hits depends entirely on how repetitive it is.
- **The test prompts do not model real traffic.** The 300 prompts are synthetic. For the long prompts, the generated documents share
  so much text that the cache matched many of them regardless of how they were labelled, so the benchmark's hit and miss labels for
  long prompts are unreliable. This is why the "High-Volume RAG Support" example uses a modest 20% hit rate.
- **The lookup tail is interpolated.** Only the cache lookup's p50, p95 and p99 were saved, so the simulation interpolates between
  them. Lookups are small next to model calls, so this has little effect unless the hit rate is very high.

## About cost

- **Fixed cost is invented.** The $50/month cache hosting figure is an assumption. At low volume it dominates the result.
- **Not included:** hosted embedding fees, cache writes on a miss, quality-check or judge calls, prompt-caching and batch discounts,
  and tokenizer differences between the two models.
- **Prices are a snapshot** of the standard tier dated 2026-12-06. Check the provider's pricing page before relying on them.
- **The baseline may not be yours.** "Always the large model" is one comparison. If you would otherwise use a mid-size model, or
  only the small one, the savings are different.

## About the models and the page

- **Two models, one provider, one day.** This is a snapshot of `gpt-6-luna` and `gpt-6-sol` as measured on 6 to 7 December 2026, not a survey of
  routing in general. Model behaviour and pricing change.
- **Newer models were not measured.** On 6 December 2026 OpenAI's pricing page also listed `gpt-6.2-sol` at the same $2.00 / $10.00 per million
  tokens as the measured `gpt-6-sol`, with cheaper cached input, as well as `gpt-6.1-sol` and `gpt-6.1-terra`. A newer large model at the same
  price may be faster or better, so the latency figures here may not describe the model a new customer would pick today.
  The small model, `gpt-6-luna`, appeared to be the current one. Re-run the benchmark with a different model by following
  [running-the-benchmark.md](running-the-benchmark.md).
- **Examples are illustrative.** The presets are chosen to show a range of outcomes, including ones where routing loses money or
  is slower. They are not typical, benchmarked or recommended settings.
- **No affiliation.** This project is independent and is not affiliated with or endorsed by OpenAI. Model names are used only to
  say what was measured.
