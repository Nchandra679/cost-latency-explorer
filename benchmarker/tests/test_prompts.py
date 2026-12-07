from benchmarker.generate_prompts import generate


def rows():
    return generate({"short": 20, "medium": 12, "long": 8}, seed=1)


def test_deterministic():
    assert rows() == rows()


def test_counts_and_kinds():
    r = rows()
    assert len(r) == 40
    for bucket, n in (("short", 20), ("medium", 12), ("long", 8)):
        b = [x for x in r if x["bucket"] == bucket]
        assert len(b) == n
        seeded = {x["group"] for x in b if x["kind"] == "seeded"}
        paras = {x["group"] for x in b if x["kind"] == "paraphrase"}
        assert seeded == paras  # every seeded prompt has exactly one paraphrase


def test_unique_prompts_and_token_ordering():
    r = rows()
    assert len({x["prompt"] for x in r}) == len(r)
    avg = lambda b: sum(x["approx_tokens"] for x in r if x["bucket"] == b) / sum(1 for x in r if x["bucket"] == b)
    assert avg("short") < avg("medium") < avg("long")


def test_ttft_by_bucket_splits_and_orders():
    import sys
    from pathlib import Path
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from run_benchmarks import ttft_by_bucket

    def rows(vals):
        return [{"bucket": b, "ttft_ms": v} for b, vs in vals.items() for v in vs]

    s = {
        "small": rows({"short": [100, 110, 120], "medium": [200, 210], "long": [300, 310]}),
        "large": rows({"short": [400, 410, 420], "medium": [500, 510], "long": [600, 610]}),
    }
    out = ttft_by_bucket(s)
    assert out["short"]["samples"] == 3 and out["long"]["small"]["p50"] == 300
    assert out["short"]["large"]["p50"] <= out["short"]["large"]["p95"] <= out["short"]["large"]["p99"]
    assert ttft_by_bucket({"small": [{"ttft_ms": 1}], "large": [{"ttft_ms": 1}]}) == {}
