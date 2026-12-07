#!/usr/bin/env python3
"""Seed the running cache with every prompt whose kind == "seeded" in benchmarker/prompts.jsonl."""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[2]
base = os.environ.get("CACHE_URL", "http://127.0.0.1:8099")
rows = [json.loads(l) for l in (ROOT / "benchmarker" / "prompts.jsonl").read_text().splitlines() if l.strip()]
items = [{"query": r["prompt"], "answer": f"cached:{r['id']}"} for r in rows if r.get("kind") == "seeded"]
if not items:
    sys.exit("No seeded prompts found. Run benchmarker/generate_prompts.py first.")
with httpx.Client(timeout=60) as c:
    c.post(f"{base}/flush").raise_for_status()
    out = c.post(f"{base}/seed", json={"items": items})
    out.raise_for_status()
print(f"Seeded {len(items)} prompts -> {out.json()}")
