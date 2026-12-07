"""Add the per-prompt-length TTFT split to an existing benchmarks.json from saved raw samples.

No API calls, no cost. Usage:
    .venv/bin/python benchmarker/split_by_bucket.py [samples.json] [benchmarks.json]
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from run_benchmarks import ttft_by_bucket  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent


def main() -> None:
    samples_path = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "benchmarker" / "raw" / "samples-full.json"
    bench_path = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "public" / "data" / "benchmarks.json"
    split = ttft_by_bucket(json.loads(samples_path.read_text()))
    if not split:
        sys.exit("Samples have no bucket labels; nothing to split.")
    data = json.loads(bench_path.read_text())
    data["ttftByBucket"] = split
    bench_path.write_text(json.dumps(data, indent=2) + "\n")
    for b, v in split.items():
        print(f"{b}: n={v['samples']} small p50={v['small']['p50']} large p50={v['large']['p50']}")


if __name__ == "__main__":
    main()
