#!/usr/bin/env python3
"""After seeding, report hit rate and median lookup latency per prompt kind.
Expect: seeded ~100% hits, paraphrase mostly hits, novel mostly misses. If novel prompts hit a lot,
raise CACHE_THRESHOLD or make the prompts more distinct before trusting the cache tier's hit/miss split."""
from __future__ import annotations

import json
import os
import statistics as st
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[2]
rows = [json.loads(l) for l in (ROOT / "benchmarker" / "prompts.jsonl").read_text().splitlines() if l.strip()]
c = httpx.Client(base_url=os.environ.get("CACHE_URL", "http://127.0.0.1:8099"), timeout=60)
by: dict = {}
for r in rows:
    by.setdefault((r["bucket"], r["kind"]), []).append(c.post("/lookup", json={"query": r["prompt"]}).json())
print(f"{'bucket':7} {'kind':10} {'n':>4} {'hit%':>6} {'median ms':>10} {'p95 ms':>8}")
for (b, k), v in sorted(by.items()):
    t = sorted(x["total_ms"] for x in v)
    print(f"{b:7} {k:10} {len(v):4} {100 * sum(x['hit'] for x in v) / len(v):6.0f} {st.median(t):10.2f} {t[int(0.95 * (len(t) - 1))]:8.2f}")
