import fakeredis
from fastapi.testclient import TestClient

from benchmarker.cache_service.app import HashEmbedder, SemanticCache, create_app


def client(threshold=0.9):
    return TestClient(create_app(r=fakeredis.FakeRedis(), embedder=HashEmbedder(), threshold=threshold))


def test_empty_cache_is_a_miss():
    c = client()
    assert c.post("/lookup", json={"query": "hello"}).json()["hit"] is False


def test_exact_repeat_hits_and_returns_answer():
    c = client()
    c.post("/store", json={"query": "What is a B-tree index?", "answer": "A1"})
    out = c.post("/lookup", json={"query": "What is a B-tree index?"}).json()
    assert out["hit"] is True and out["answer"] == "A1" and out["score"] > 0.99


def test_unrelated_query_misses():
    c = client()
    c.post("/store", json={"query": "What is a B-tree index?", "answer": "A1"})
    assert c.post("/lookup", json={"query": "zzzz qqqq wwww xxxx"}).json()["hit"] is False


def test_seed_flush_and_health():
    c = client()
    c.post("/seed", json={"items": [{"query": "one"}, {"query": "two"}]})
    assert c.get("/health").json()["entries"] == 2
    assert c.post("/flush").json()["deleted"] == 2
    assert c.get("/health").json()["entries"] == 0


def test_reload_from_redis():
    r = fakeredis.FakeRedis()
    emb = HashEmbedder()
    SemanticCache(r, emb, 0.9).store("persisted question", "A")
    fresh = SemanticCache(r, emb, 0.9)
    assert fresh.lookup("persisted question")["hit"] is True


def test_latency_fields_present():
    c = client()
    c.post("/store", json={"query": "x", "answer": "y"})
    out = c.post("/lookup", json={"query": "x"}).json()
    assert 0 <= out["embed_ms"] <= out["total_ms"]
