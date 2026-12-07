#!/usr/bin/env python3
"""Measure TTFT, tokens/sec and P50/P95/P99 for the small, large and cache tiers, then write
public/data/benchmarks.json for the static UI.

Spends real money on API calls. Nothing is sent unless you pass --yes.

  .venv/bin/python benchmarker/run_benchmarks.py --dry-run
  .venv/bin/python benchmarker/run_benchmarks.py --yes
"""
from __future__ import annotations

import argparse
import asyncio
import json
import math
import os
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import NamedTuple, Optional

import httpx

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "benchmarker" / "pricing_config.json"
OUT = ROOT / "public" / "data" / "benchmarks.json"


def percentile(values: list[float], q: float) -> float:
    """Nearest-rank percentile, q in 0..100."""
    if not values:
        raise ValueError("no samples")
    s = sorted(values)
    k = max(1, math.ceil(q / 100 * len(s)))
    return s[k - 1]


def pcts(values: list[float]) -> dict:
    return {f"p{q}": round(percentile(values, q), 2) for q in (50, 95, 99)}


def ttft_by_bucket(samples: dict, buckets=("short", "medium", "long")) -> dict:
    """TTFT percentiles per prompt-length bucket for the small and large tiers.

    Tokens/sec is deliberately not split: it depends on output length, which varies by bucket
    (long prompts produced very short answers), so a per-bucket TPS would be misleading.
    Returns {} if the samples carry no bucket labels.
    """
    out = {}
    for b in buckets:
        per = {t: [x["ttft_ms"] for x in samples.get(t, []) if x.get("bucket") == b] for t in ("small", "large")}
        if not per["small"] or not per["large"]:
            return {}
        out[b] = {"samples": min(len(per["small"]), len(per["large"])), "small": pcts(per["small"]), "large": pcts(per["large"])}
    return out


# Throughput from very short completions is dominated by ramp-up noise, so it is excluded from the
# per-request throughput sample (the long prompts produced a median of only ~19 output tokens).
MIN_TPS_OUT_TOKENS = 100


def latency_samples(samples: dict, buckets=("short", "medium", "long")) -> dict:
    """Empirical per-request samples the browser uses to compute true mixture percentiles.

    Per model tier: TTFT samples grouped by prompt-length bucket, and one pooled list of
    throughput (tokens/sec) samples taken from completions of at least MIN_TPS_OUT_TOKENS tokens.
    TTFT and throughput are drawn independently by the calculator (they are weakly related).
    Returns {} if the samples carry no bucket labels.
    """
    out = {}
    for t in ("small", "large"):
        rows = samples.get(t, [])
        ttft = {b: [round(x["ttft_ms"], 1) for x in rows if x.get("bucket") == b] for b in buckets}
        tps = [round(x["tps"], 1) for x in rows if x.get("out_tokens", 0) >= MIN_TPS_OUT_TOKENS and x.get("tps", 0) > 0]
        if not all(ttft.values()) or not tps:
            return {}
        out[t] = {"ttft": ttft, "tps": tps}
    return out


def slow_tail_pcts(values: list[float]) -> dict:
    """Throughput at each latency percentile: the p95/p99 entries are the *slow* tail (low percentiles of tps)."""
    return {
        "p50": round(percentile(values, 50), 2),
        "p95": round(percentile(values, 5), 2),
        "p99": round(percentile(values, 1), 2),
    }


def prompt_summary(path: Path) -> str:
    """Human-readable prompt-length summary for the methodology drawer (approx tokens = chars / 4)."""
    rows = [json.loads(line) for line in path.read_text().splitlines() if line.strip()]
    parts = []
    for b in ("short", "medium", "long"):
        t = sorted(r.get("approx_tokens", 0) for r in rows if r.get("bucket") == b)
        if t:
            parts.append(f"{b}: {len(t)} prompts, ~{t[0]}-{t[-1]} tokens (median ~{t[len(t) // 2]})")
    return "; ".join(parts) or f"{len(rows)} prompts"


def load_rows(path: Path, count: int) -> list[dict]:
    if not path.exists():
        sys.exit(f"Missing prompt file: {path}. Run benchmarker/generate_prompts.py first.")
    rows = [json.loads(line) for line in path.read_text().splitlines() if line.strip()]
    if not rows:
        sys.exit("Prompt file is empty.")
    return [rows[i % len(rows)] for i in range(count)]


def estimate_cost(rows: list[dict], cfg: dict, max_out: int) -> dict:
    """Upper-bound USD estimate: every call emits max_out tokens; input tokens ~ chars/4 (the generator's approx_tokens)."""
    tin = sum(r.get("approx_tokens", 0) for r in rows)
    out = {}
    for tid in ("small", "large"):
        t = cfg["tiers"][tid]
        out[tid] = (tin * t["input_per_1m"] + len(rows) * max_out * t["output_per_1m"]) / 1e6
    out["total"] = out["small"] + out["large"]
    out["input_tokens_per_tier"] = tin
    return out


class StreamResult(NamedTuple):
    ttft_ms: float
    tps: float
    in_tokens: int
    out_tokens: int
    thinking_blocks: int


class _Parser:
    """Accumulates one streamed response. feed() takes raw SSE lines and a timestamp."""

    def __init__(self) -> None:
        self.first: Optional[float] = None
        self.in_tokens = 0
        self.out_tokens = 0
        self.chunks = 0
        self.thinking = 0

    def _text(self, now: float) -> None:
        self.chunks += 1
        if self.first is None:
            self.first = now

    def result(self, start: float, end: float) -> StreamResult:
        if self.first is None:
            raise RuntimeError("no text received")
        n = self.out_tokens or self.chunks  # exact usage when the API reports it, else chunk count
        gen_s = max(end - self.first, 1e-6)
        # the first token arrives at TTFT, so the remaining n-1 tokens are generated over gen_s
        return StreamResult((self.first - start) * 1000, max(n - 1, 1) / gen_s, self.in_tokens, n, self.thinking)


class AnthropicParser(_Parser):
    def feed(self, line: str, now: float) -> None:
        if not line.startswith("data:"):
            return
        try:
            d = json.loads(line[5:])
        except json.JSONDecodeError:
            return
        t = d.get("type")
        if t == "message_start":
            u = d.get("message", {}).get("usage", {})
            self.in_tokens = (u.get("input_tokens", 0) + u.get("cache_creation_input_tokens", 0)
                              + u.get("cache_read_input_tokens", 0))
        elif t == "content_block_start":
            if d.get("content_block", {}).get("type") in ("thinking", "redacted_thinking"):
                self.thinking += 1
        elif t == "content_block_delta":
            delta = d.get("delta", {})
            if delta.get("type") == "text_delta" and delta.get("text"):
                self._text(now)
        elif t == "message_delta":
            self.out_tokens = d.get("usage", {}).get("output_tokens", self.out_tokens)
        elif t == "error":
            raise RuntimeError(f"stream error: {d.get('error', {}).get('message', 'unknown')[:200]}")


class OpenAIParser(_Parser):
    def feed(self, line: str, now: float) -> None:
        if not line.startswith("data:") or line.strip() == "data: [DONE]":
            return
        try:
            d = json.loads(line[5:])
        except json.JSONDecodeError:
            return
        if d.get("usage"):
            self.in_tokens = d["usage"].get("prompt_tokens", 0)
            self.out_tokens = d["usage"].get("completion_tokens", 0)
        for ch in d.get("choices", []):
            if ch.get("delta", {}).get("content"):
                self._text(now)


PARSERS = {"openai": OpenAIParser, "anthropic": AnthropicParser}


def build_request(tier: dict, prompt: str, max_tokens: int) -> tuple[str, dict, dict]:
    """Return (url, headers, json_body) for the tier's provider. tier['request_extra'] is merged into the body."""
    provider = tier.get("provider", "openai")
    key = os.environ.get(tier["api_key_env"], "")
    if not key:
        sys.exit(f"Set {tier['api_key_env']} in your environment.")
    base = tier["base_url"].rstrip("/")
    msgs = [{"role": "user", "content": prompt}]
    if provider == "anthropic":
        url = f"{base}/v1/messages"
        headers = {"x-api-key": key, "anthropic-version": tier.get("anthropic_version", "2023-06-01")}
        body = {"model": tier["model"], "max_tokens": max_tokens, "stream": True, "messages": msgs}
    elif provider == "openai":
        url = f"{base}/chat/completions"
        headers = {"Authorization": f"Bearer {key}"}
        body = {"model": tier["model"], "stream": True, "stream_options": {"include_usage": True},
                tier.get("max_tokens_param", "max_completion_tokens"): max_tokens, "messages": msgs}
    else:
        sys.exit(f"Unknown provider {provider!r} (use 'openai' or 'anthropic').")
    body.update(tier.get("request_extra", {}))
    return url, headers, body


async def stream_once(client: httpx.AsyncClient, tier: dict, prompt: str, max_tokens: int) -> StreamResult:
    """One streamed completion. TTFT = start -> first visible text; TPS uses API-reported output tokens."""
    url, headers, body = build_request(tier, prompt, max_tokens)
    parser = PARSERS[tier.get("provider", "openai")]()
    start = last = time.perf_counter()
    async with client.stream("POST", url, json=body, headers=headers) as r:
        if r.status_code >= 400:
            detail = (await r.aread()).decode(errors="replace")[:300]
            raise RuntimeError(f"HTTP {r.status_code}: {detail}")
        async for line in r.aiter_lines():
            last = time.perf_counter()
            parser.feed(line, last)
    return parser.result(start, last)


async def cache_once(client: httpx.AsyncClient, url: str, prompt: str) -> float:
    start = time.perf_counter()
    r = await client.post(url, json={"query": prompt})
    r.raise_for_status()
    return (time.perf_counter() - start) * 1000


class RateLimiter:
    """Spaces request starts at least 60/rpm seconds apart (rpm=0 means unlimited)."""

    def __init__(self, rpm: float) -> None:
        self.gap = 60.0 / rpm if rpm else 0.0
        self.next_at = 0.0
        self.lock = asyncio.Lock()

    async def acquire(self) -> None:
        async with self.lock:
            now = time.monotonic()
            wait = self.next_at - now
            if wait > 0:
                await asyncio.sleep(wait)
            self.next_at = max(now, self.next_at) + self.gap


def retry_after_s(message: str, default: float = 15.0) -> float:
    m = re.search(r"try again in ([0-9.]+)\s*(ms|s|m)\b", message)
    if not m:
        return default
    v = float(m.group(1))
    return v / 1000 if m.group(2) == "ms" else v * 60 if m.group(2) == "m" else v


async def paced_stream(client, tier: dict, prompt: str, max_tokens: int, limiter: RateLimiter, max_retries: int = 6):
    """stream_once with per-tier pacing and retry on HTTP 429. Each attempt is timed on its own, and a 429 is
    rejected before any tokens stream, so waits and retries never enter the latency samples."""
    for attempt in range(max_retries + 1):
        await limiter.acquire()
        try:
            return await stream_once(client, tier, prompt, max_tokens)
        except RuntimeError as e:
            msg = str(e)
            if "HTTP 429" in msg and "insufficient_quota" not in msg and attempt < max_retries:
                await asyncio.sleep(retry_after_s(msg) + 1.0)
                continue
            raise


async def bounded(sem: asyncio.Semaphore, coro):
    async with sem:
        try:
            return await coro
        except Exception as e:  # keep going; report failures at the end
            return e


async def measure_network(client: httpx.AsyncClient, url: str, n: int = 50) -> list[float]:
    out = []
    for _ in range(n):
        t = time.perf_counter()
        await client.get(url)
        out.append((time.perf_counter() - t) * 1000)
    return out


async def main(args: argparse.Namespace) -> None:
    cfg = json.loads(Path(args.config).read_text())
    pc = cfg["prompts"]
    n, conc = (args.limit or pc["count"]), pc["concurrency"]
    rows = load_rows(ROOT / pc["file"], n)
    prompts = [r["prompt"] for r in rows]
    calls = 2 * n + (n if os.environ.get(cfg["tiers"]["cache"]["lookup_url_env"]) else 0)
    est = estimate_cost(rows, cfg, pc["max_output_tokens"])
    print(f"Plan: {n} prompts x small + large streaming calls (+ cache lookups if configured) = ~{calls} requests, concurrency {conc}.")
    print(f"Models: small={cfg['tiers']['small']['model']} ({cfg['tiers']['small'].get('provider', 'openai')}), "
          f"large={cfg['tiers']['large']['model']} ({cfg['tiers']['large'].get('provider', 'openai')})")
    print(f"Estimated MAX spend: ${est['total']:.2f} (small ${est['small']:.3f}, large ${est['large']:.3f}); "
          f"~{est['input_tokens_per_tier']:,} input tokens per tier, <= {pc['max_output_tokens']} output tokens per call. "
          "Hidden reasoning tokens, if any, are extra.")
    for tid in ("small", "large"):
        rpm = cfg["tiers"][tid].get("rpm", 0)
        if rpm:
            print(f"  {tid}: rate limited to {rpm} requests/min -> at least {n / rpm:.1f} min")
    if args.limit:
        print("PILOT: results go to benchmarker/raw/pilot.json, not public/data/benchmarks.json")
    if args.dry_run:
        print("Dry run: nothing sent.")
        return
    if args.limit and args.limit < 10:
        sys.exit("--limit must be at least 10 (the runner needs >= 10 successful samples per tier).")
    if not args.yes:
        sys.exit("Refusing to spend money without --yes.")

    sem = asyncio.Semaphore(conc)
    tiers_out: dict = {}
    samples_out: dict = {}
    async with httpx.AsyncClient(timeout=httpx.Timeout(120.0)) as client:
        thinking_total = 0
        for tid in ("small", "large"):
            t = cfg["tiers"][tid]
            limiter = RateLimiter(t.get("rpm", 0))
            tier_sem = asyncio.Semaphore(t.get("concurrency", conc))
            res = await asyncio.gather(*[bounded(tier_sem, paced_stream(client, t, p, pc["max_output_tokens"], limiter)) for p in prompts])
            ok = [r for r in res if not isinstance(r, BaseException)]
            errs = [r for r in res if isinstance(r, BaseException)]
            print(f"{tid}: {len(ok)}/{n} succeeded")
            if errs:
                print(f"  first error: {errs[0]}")
            if len(ok) < max(1, n // 2):
                sys.exit(f"Too few successful samples for {tid}; fix config and retry.")
            th = sum(r.thinking_blocks for r in ok)
            thinking_total += th
            med_out = sorted(r.out_tokens for r in ok)[len(ok) // 2]
            print(f"  median output tokens {med_out}; thinking blocks seen: {th}")
            tiers_out[tid] = {
                "id": tid, "label": t["label"], "model": t["model"], "samples": len(ok),
                "ttftMs": pcts([r.ttft_ms for r in ok]), "tps": slow_tail_pcts([r.tps for r in ok]),
                "inputPer1M": t["input_per_1m"], "outputPer1M": t["output_per_1m"],
            }
            samples_out[tid] = [
                {"id": row["id"], "bucket": row.get("bucket"), "kind": row.get("kind"), "ttft_ms": round(r.ttft_ms, 2),
                 "tps": round(r.tps, 2), "in_tokens": r.in_tokens, "out_tokens": r.out_tokens}
                for row, r in zip(rows, res) if not isinstance(r, BaseException)
            ]
            raw_dir = ROOT / "benchmarker" / "raw"
            raw_dir.mkdir(parents=True, exist_ok=True)
            tag = "pilot" if args.limit else "full"
            (raw_dir / f"samples-{tag}.json").write_text(json.dumps(samples_out) + "\n")
            (raw_dir / f"partial-{tag}.json").write_text(json.dumps(tiers_out, indent=2) + "\n")
        if thinking_total:
            print(f"WARNING: {thinking_total} thinking blocks were returned. Latency/cost include hidden reasoning; "
                  "pin thinking/effort in request_extra or disclose it in the methodology.")
        cache_url = os.environ.get(cfg["tiers"]["cache"]["lookup_url_env"], "")
        if not cache_url:
            sys.exit("Set CACHE_LOOKUP_URL to a cache lookup endpoint (POST {query}) or edit the runner.")
        # one lookup at a time: concurrent embeddings would contend for CPU and inflate the measured latency
        cache_sem = asyncio.Semaphore(1)
        res = await asyncio.gather(*[bounded(cache_sem, cache_once(client, cache_url, p)) for p in prompts])
        ok = [r for r in res if not isinstance(r, Exception)]
        print(f"cache: {len(ok)}/{n} succeeded")
        base = cfg["tiers"]["small"]["base_url"]
        net = await measure_network(client, base)
        ct = cfg["tiers"]["cache"]
        tiers_out["cache"] = {
            "id": "cache", "label": ct["label"], "model": "semantic-cache", "samples": len(ok),
            "ttftMs": pcts(ok), "tps": {"p50": 1, "p95": 1, "p99": 1},
            "inputPer1M": 0, "outputPer1M": 0, "perRequestUsd": ct["per_request_usd"],
        }

    out = {
        "meta": {
            "placeholder": False,
            "collectedAt": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
            "pricingAsOf": cfg["pricing_as_of"], "region": cfg["region"],
            "promptLengthsTokens": f"{prompt_summary(ROOT / pc['file'])}; max {pc['max_output_tokens']} output tokens",
            "samplesPerTier": n,
            "notes": ("TTFT = time to first visible text token. Tokens/sec uses the API-reported output token count over the time after the first token. "
                      f"Request settings: " + json.dumps({k: cfg["tiers"][k].get("request_extra", {}) for k in ("small", "large")}) +
                      f"; thinking blocks returned: {thinking_total}."),
        },
        "networkMs": pcts(net),
        "infraMonthlyUsd": cfg["infra_monthly_usd"],
        "tiers": tiers_out,
    }
    split = ttft_by_bucket(samples_out)
    if split:
        out["ttftByBucket"] = split
    lat = latency_samples(samples_out)
    if lat:
        out["samples"] = lat
    out_path = OUT
    if args.limit:  # pilot: never overwrite the public dataset with a tiny sample
        out_path = ROOT / "benchmarker" / "raw" / "pilot.json"
        out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(out, indent=2) + "\n")
    print(f"Wrote {out_path}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--limit", type=int, default=0, help="pilot: use only N prompts per tier (min 10); writes benchmarker/raw/pilot.json")
    ap.add_argument("--config", default=str(CONFIG), help="pricing/provider config (default: benchmarker/pricing_config.json)")
    ap.add_argument("--yes", action="store_true", help="confirm that real API calls (which cost money) are OK")
    asyncio.run(main(ap.parse_args()))
