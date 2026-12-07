"""Add derived fields to an existing benchmarks.json from saved raw samples: the per-prompt-length
TTFT split (ttftByBucket) and the empirical latency samples (samples) used for true mixture percentiles.

No API calls, no cost. Usage:
    .venv/bin/python benchmarker/bake_from_samples.py [samples.json] [benchmarks.json]
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from run_benchmarks import latency_samples, ttft_by_bucket  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent


def main() -> None:
    samples_path = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "benchmarker" / "raw" / "samples-full.json"
    bench_path = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "public" / "data" / "benchmarks.json"
    split = ttft_by_bucket(json.loads(samples_path.read_text()))
    if not split:
        sys.exit("Samples have no bucket labels; nothing to split.")
    data = json.loads(bench_path.read_text())
    data["ttftByBucket"] = split
    lat = latency_samples(json.loads(samples_path.read_text()))
    if not lat:
        sys.exit("Samples are missing buckets or throughput data; cannot bake latency samples.")
    data["samples"] = lat
    bench_path.write_text(json.dumps(data, indent=2) + "\n")
    for b, v in split.items():
        print(f"{b}: n={v['samples']} small p50={v['small']['p50']} large p50={v['large']['p50']}")
    for t, v in lat.items():
        print(f"{t}: ttft n={sum(len(x) for x in v['ttft'].values())}, throughput n={len(v['tps'])}")


if __name__ == "__main__":
    main()
