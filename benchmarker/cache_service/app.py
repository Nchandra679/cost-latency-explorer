"""Local semantic cache used as the "cache tier" in the benchmark.

Design (document this in the methodology drawer):
- Entries (query, answer, embedding) are persisted in Redis hashes.
- Similarity search is brute-force cosine over an in-memory matrix mirrored from Redis.
  Plain Redis has no vector index, so this is NOT RediSearch/HNSW latency.
- On a hit, the answer is fetched from Redis (a real round trip).
- The measured lookup latency INCLUDES embedding the query, as a real semantic cache must.

Env: REDIS_URL (default redis://localhost:6380/0), CACHE_THRESHOLD (default 0.90, tuned for bge-small on benchmarker/prompts.jsonl),
     EMBEDDER=fastembed|hash (default fastembed), EMBED_MODEL (default BAAI/bge-small-en-v1.5)
"""
from __future__ import annotations

import hashlib
import os
import threading
import time
from typing import List, Optional

import numpy as np
import redis
from fastapi import FastAPI
from pydantic import BaseModel

PREFIX = "semcache:"


class HashEmbedder:
    """Deterministic character 3-gram hashing. For tests/CI only: it is NOT semantic."""

    name = "hash"
    dim = 256

    def embed(self, text: str) -> np.ndarray:
        v = np.zeros(self.dim, dtype=np.float32)
        t = f"  {text.lower()}  "
        for i in range(len(t) - 2):
            h = int(hashlib.md5(t[i : i + 3].encode()).hexdigest()[:8], 16)
            v[h % self.dim] += 1.0
        n = np.linalg.norm(v)
        return v / n if n else v


class FastEmbedder:
    """ONNX sentence embeddings via fastembed. Downloads the model on first use."""

    def __init__(self, model: str) -> None:
        from fastembed import TextEmbedding  # imported lazily so tests don't need it

        self.name = f"fastembed:{model}"
        self._m = TextEmbedding(model_name=model)
        self.dim = len(self.embed("warmup"))

    def embed(self, text: str) -> np.ndarray:
        v = np.asarray(next(iter(self._m.embed([text]))), dtype=np.float32)
        n = np.linalg.norm(v)
        return v / n if n else v


class SemanticCache:
    def __init__(self, r: "redis.Redis", embedder, threshold: float) -> None:
        self.r, self.e, self.t = r, embedder, threshold
        self.lock = threading.Lock()
        self.ids: List[str] = []
        self.mat = np.zeros((0, embedder.dim), dtype=np.float32)
        self._load()

    def _load(self) -> None:
        for key in self.r.scan_iter(match=f"{PREFIX}*"):
            raw = self.r.hget(key, "v")
            if raw is None:
                continue
            vec = np.frombuffer(raw, dtype=np.float32)
            if vec.shape[0] != self.e.dim:
                continue  # entry from a different embedder; ignore
            self.ids.append(key.decode() if isinstance(key, bytes) else key)
            self.mat = np.vstack([self.mat, vec[None, :]])

    @staticmethod
    def _key(query: str) -> str:
        return PREFIX + hashlib.sha1(query.encode()).hexdigest()[:16]

    def store(self, query: str, answer: str) -> None:
        vec = self.e.embed(query)
        key = self._key(query)
        self.r.hset(key, mapping={"q": query, "a": answer, "v": vec.tobytes()})
        with self.lock:
            if key in self.ids:
                self.mat[self.ids.index(key)] = vec
            else:
                self.ids.append(key)
                self.mat = np.vstack([self.mat, vec[None, :]])

    def lookup(self, query: str) -> dict:
        t0 = time.perf_counter()
        vec = self.e.embed(query)
        t1 = time.perf_counter()
        with self.lock:
            if not self.ids:
                best, score = None, 0.0
            else:
                sims = self.mat @ vec
                i = int(np.argmax(sims))
                best, score = self.ids[i], float(sims[i])
        answer: Optional[str] = None
        hit = best is not None and score >= self.t
        if hit:
            raw = self.r.hget(best, "a")
            answer = raw.decode() if isinstance(raw, bytes) else raw
        t2 = time.perf_counter()
        return {"hit": hit, "score": round(score, 4), "answer": answer,
                "embed_ms": round((t1 - t0) * 1000, 3), "total_ms": round((t2 - t0) * 1000, 3)}

    def flush(self) -> int:
        n = 0
        for key in list(self.r.scan_iter(match=f"{PREFIX}*")):
            self.r.delete(key)
            n += 1
        with self.lock:
            self.ids = []
            self.mat = np.zeros((0, self.e.dim), dtype=np.float32)
        return n


class Lookup(BaseModel):
    query: str


class Item(BaseModel):
    query: str
    answer: str = "cached answer"


class Seed(BaseModel):
    items: List[Item]


def make_embedder():
    kind = os.environ.get("EMBEDDER", "fastembed")
    if kind == "hash":
        return HashEmbedder()
    return FastEmbedder(os.environ.get("EMBED_MODEL", "BAAI/bge-small-en-v1.5"))


def create_app(r: Optional["redis.Redis"] = None, embedder=None, threshold: Optional[float] = None) -> FastAPI:
    r = r or redis.Redis.from_url(os.environ.get("REDIS_URL", "redis://localhost:6380/0"))
    embedder = embedder or make_embedder()
    threshold = threshold if threshold is not None else float(os.environ.get("CACHE_THRESHOLD", "0.90"))
    cache = SemanticCache(r, embedder, threshold)
    app = FastAPI(title="local semantic cache")

    @app.get("/health")
    def health():
        return {"ok": True, "entries": len(cache.ids), "embedder": embedder.name, "threshold": threshold}

    @app.post("/lookup")
    def lookup(body: Lookup):
        return cache.lookup(body.query)

    @app.post("/store")
    def store(body: Item):
        cache.store(body.query, body.answer)
        return {"ok": True}

    @app.post("/seed")
    def seed(body: Seed):
        for it in body.items:
            cache.store(it.query, it.answer)
        return {"ok": True, "entries": len(cache.ids)}

    @app.post("/flush")
    def flush():
        return {"deleted": cache.flush()}

    return app


def app_factory() -> FastAPI:  # uvicorn --factory benchmarker.cache_service.app:app_factory
    return create_app()
