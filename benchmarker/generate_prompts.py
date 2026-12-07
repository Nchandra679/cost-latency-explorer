#!/usr/bin/env python3
"""Generate benchmarker/prompts.jsonl deterministically. No API calls, synthetic non-sensitive content only.

Buckets (what the UI's token sliders roughly span):
  short  ~15-40 tokens   chat-style questions
  medium ~100-250 tokens design/briefing prompts
  long   ~800-2000 tokens RAG-style: several context passages + a question

Kinds (for the cache tier; the UI's cache hit rate is a slider, not measured here):
  seeded     stored in the cache before the benchmark (an exact repeat hits)
  paraphrase reworded version of a seeded prompt (a semantic hit if the cache works)
  novel      never stored (a miss)
"""
from __future__ import annotations

import argparse
import json
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

TOPICS = [
    "a B-tree index", "TCP slow start", "consistent hashing", "write-ahead logging", "a bloom filter",
    "the CAP theorem", "optimistic concurrency control", "a circuit breaker", "backpressure in streams",
    "a skip list", "MVCC in databases", "the Raft consensus algorithm", "a CDN edge cache", "gRPC streaming",
    "idempotency keys", "exponential backoff with jitter", "a token bucket rate limiter", "event sourcing",
    "database sharding", "a read replica", "HTTP/2 multiplexing", "TLS session resumption", "a trie data structure",
    "garbage collection pauses", "memory-mapped files", "a LRU cache", "the saga pattern", "blue-green deployment",
    "canary releases", "feature flags", "a dead letter queue", "cursor-based pagination", "a materialized view",
    "columnar storage", "the outbox pattern", "service discovery", "a reverse proxy", "zero-downtime migrations",
    "copy-on-write filesystems", "vector clocks", "gossip protocols", "a B+ tree versus an LSM tree",
    "connection pooling", "N+1 query problems", "a content-addressed store", "structured logging", "distributed tracing",
    "SLO error budgets", "a load balancer health check", "CRDTs", "a two-phase commit", "sticky sessions",
    "an API gateway", "schema evolution in Avro", "a Merkle tree", "cache stampede protection", "rate limiting by IP",
    "a write-through cache", "tail latency amplification", "hedged requests",
]

SHORT_PAIRS = [
    ("What is {t}?", "Can you explain what {t} is?"),
    ("How does {t} work?", "Explain how {t} works."),
    ("What are the trade-offs of {t}?", "What are the pros and cons of {t}?"),
    ("Give me a quick overview of {t}.", "Briefly summarize {t}."),
    ("When should I use {t}?", "In which situations is {t} a good idea?"),
    ("What are common mistakes with {t}?", "What pitfalls do people hit when using {t}?"),
]

SYSTEMS = [
    "a ticket booking service", "a real-time chat backend", "a photo sharing app", "a food delivery dispatcher",
    "an internal metrics dashboard", "a multi-tenant billing system", "a document search engine", "a ride matching service",
    "an IoT telemetry pipeline", "a collaborative whiteboard", "a feature flag service", "a notification platform",
    "a log aggregation pipeline", "an inventory management API", "a video transcoding queue",
]
REQS = [
    "p99 latency under 300 ms", "99.95% monthly availability", "support for 50k concurrent users",
    "audit logs kept for 90 days", "zero data loss on node failure", "deploys without downtime",
    "per-tenant rate limits", "regional data residency", "sub-second search over 20M records",
    "idempotent writes", "graceful degradation when a dependency is down", "cost under a fixed monthly budget",
    "a rollback path for every release", "role-based access control", "exactly-once processing of events",
]
CONSTRAINTS = [
    "a team of four engineers and a three month deadline", "a single cloud region at launch",
    "an existing PostgreSQL database that cannot be replaced", "no dedicated operations staff",
    "traffic that spikes ten times during promotions", "a mix of mobile and web clients",
]
MEDIUM_PAIRS = [
    ("I'm designing {s}. Requirements: {r}. Constraints: {c}. Propose an architecture and list the top three risks.",
     "We are building {s} and need to meet these requirements: {r}. We are limited by {c}. Describe a suitable architecture and name the three biggest risks."),
    ("Draft a short technical design note for {s}. It must provide {r}, and we have {c}. Include a rollout plan.",
     "Write a concise design document for {s}. Requirements are {r}. Our situation: {c}. Add a phased rollout plan."),
]

PRODUCTS = ["Northwind Cloud", "Contoso Queue", "Fabrikam Store", "Tailspin Search", "Litware Sync"]
FEATURES = ["event retention", "cross-region replication", "batch export", "audit trail", "role mapping",
            "scheduled snapshots", "webhook delivery", "custom domains", "usage alerts", "key rotation"]
REGIONS = ["us-east", "eu-west", "ap-south", "us-west", "eu-north"]
PLANS = ["Starter", "Team", "Business", "Enterprise"]
SENT = [
    "{p} supports {f} on the {plan} plan and above, with a default limit of {n} per project.",
    "In {r}, {f} is enabled by default; elsewhere an administrator must turn it on in settings.",
    "Changes to {f} take up to {m} minutes to propagate and are recorded in the audit trail.",
    "The {plan} plan includes {n} units of {f} per month, and extra usage is billed per unit.",
    "If {f} fails, the system retries {m} times with exponential backoff before alerting the project owner.",
    "Customers on the {plan} plan can request a higher {f} limit through support, usually answered within {m} business days.",
    "{f} data is stored in {r} unless the project is pinned to another region at creation time.",
    "Disabling {f} does not delete existing data; it is retained for {n} days and then removed.",
]
RAG_QS = [
    ("What is the default limit for {f} on the {plan} plan?", "How many units of {f} does the {plan} plan allow by default?"),
    ("How long does a change to {f} take to propagate?", "After I change {f}, how many minutes until it takes effect?"),
    ("What happens to my data if I disable {f}?", "If {f} is turned off, is the existing data deleted?"),
]


def approx_tokens(text: str) -> int:
    return max(1, round(len(text) / 4))


def passage(rng: random.Random, product: str, feature: str, plan: str) -> str:
    sents = rng.sample(SENT, 6)
    return " ".join(
        s.format(p=product, f=rng.choice(FEATURES) if i else feature, plan=plan if i % 2 == 0 else rng.choice(PLANS),
                 r=rng.choice(REGIONS), n=rng.choice([5, 10, 20, 50, 100, 250]), m=rng.choice([2, 5, 10, 15, 30]))
        for i, s in enumerate(sents)
    )


def pool(items: list, which: str) -> list:
    """Seeded and novel prompts draw from disjoint halves so a "novel" prompt is genuinely unrelated."""
    half = len(items) // 2
    return items[:half] if which == "seeded" else items[half:]


def make_short(rng: random.Random, used: set, which: str):
    while True:
        t, (a, b) = rng.choice(pool(TOPICS, which)), rng.choice(SHORT_PAIRS)
        if (t, a) not in used:
            used.add((t, a))
            return (a.format(t=t) + " Keep the answer under 150 words and include one concrete example.",
                    b.format(t=t) + " Please answer in under 150 words, with a concrete example.")


def make_medium(rng: random.Random, used: set, which: str):
    while True:
        s, c = rng.choice(pool(SYSTEMS, which)), rng.choice(CONSTRAINTS)
        r = ", ".join(rng.sample(REQS, 5))
        a, b = rng.choice(MEDIUM_PAIRS)
        key = (s, r, c)
        if key not in used:
            used.add(key)
            return (a.format(s=s, r=r, c=c) + " Also cover observability, data migration, failure handling, and how you would test the design under load.",
                    b.format(s=s, r=r, c=c) + " Please also address monitoring, migrating existing data, handling failures, and load testing.")


def make_long(rng: random.Random, used: set, which: str):
    while True:
        product, feature, plan = rng.choice(pool(PRODUCTS, which)), rng.choice(FEATURES), rng.choice(PLANS)
        seed = rng.randrange(10**9)
        if seed in used:
            continue
        used.add(seed)
        prng = random.Random(seed)
        paras = [passage(prng, product, feature if i == 0 else prng.choice(FEATURES), plan) for i in range(prng.randint(6, 14))]
        context = "\n\n".join(f"[Doc {i + 1}] {p}" for i, p in enumerate(paras))
        qa, qb = rng.choice(RAG_QS)
        head = "Answer the question using only the documentation below. If the answer is not present, say so.\n\n"
        return (f"{head}{context}\n\nQuestion: {qa.format(f=feature, plan=plan)}",
                f"{head}{context}\n\nQuestion: {qb.format(f=feature, plan=plan)}")


MAKERS = {"short": make_short, "medium": make_medium, "long": make_long}


def generate(counts: dict, seed: int) -> list:
    rng = random.Random(seed)
    rows = []
    for bucket, n in counts.items():
        n_seed = round(n * 0.25)
        n_novel = n - 2 * n_seed
        used: set = set()
        for i in range(n_seed + n_novel):
            kind = "seeded" if i < n_seed else "novel"
            base, para = MAKERS[bucket](rng, used, kind)
            gid = f"{bucket}-{i:03d}"
            rows.append({"id": gid, "bucket": bucket, "kind": kind, "group": gid, "prompt": base})
            if i < n_seed:
                rows.append({"id": f"{gid}-p", "bucket": bucket, "kind": "paraphrase", "group": gid, "prompt": para})
    for r in rows:
        r["approx_tokens"] = approx_tokens(r["prompt"])
    rng.shuffle(rows)
    return rows


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--short", type=int, default=120)
    ap.add_argument("--medium", type=int, default=90)
    ap.add_argument("--long", type=int, default=90)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--out", default=str(ROOT / "benchmarker" / "prompts.jsonl"))
    a = ap.parse_args()
    rows = generate({"short": a.short, "medium": a.medium, "long": a.long}, a.seed)
    Path(a.out).write_text("".join(json.dumps(r) + "\n" for r in rows))
    for b in ("short", "medium", "long"):
        toks = sorted(r["approx_tokens"] for r in rows if r["bucket"] == b)
        kinds = {k: sum(1 for r in rows if r["bucket"] == b and r["kind"] == k) for k in ("seeded", "paraphrase", "novel")}
        print(f"{b:6} n={len(toks):3}  approx tokens min/median/max = {toks[0]}/{toks[len(toks)//2]}/{toks[-1]}  {kinds}")
    print(f"Wrote {len(rows)} prompts to {a.out}")
