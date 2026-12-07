import json

import pytest

from benchmarker.run_benchmarks import AnthropicParser, OpenAIParser, percentile, slow_tail_pcts


def sse(**d):
    return "data: " + json.dumps(d)


def feed(parser, lines):
    t = 0.0
    for line in lines:
        t += 0.1
        parser.feed(line, t)


def test_anthropic_exact_usage_and_ttft():
    p = AnthropicParser()
    feed(p, [
        "event: message_start",
        sse(type="message_start", message={"usage": {"input_tokens": 100, "cache_read_input_tokens": 5}}),
        sse(type="content_block_start", index=0, content_block={"type": "text", "text": ""}),
        sse(type="content_block_delta", index=0, delta={"type": "text_delta", "text": "Hi"}),
        sse(type="content_block_delta", index=0, delta={"type": "text_delta", "text": " there"}),
        sse(type="message_delta", delta={"stop_reason": "end_turn"}, usage={"output_tokens": 11}),
        sse(type="message_stop"),
    ])
    r = p.result(start=0.0, end=1.5)
    assert r.in_tokens == 105 and r.out_tokens == 11 and r.thinking_blocks == 0
    assert r.ttft_ms == pytest.approx(400.0)  # first text delta is the 4th line = t0.4
    assert r.tps == pytest.approx(10 / 1.1)  # (11-1) tokens over end - first


def test_anthropic_counts_thinking_blocks_and_includes_them_in_ttft():
    p = AnthropicParser()
    feed(p, [
        sse(type="content_block_start", index=0, content_block={"type": "thinking", "thinking": ""}),
        sse(type="content_block_delta", index=0, delta={"type": "thinking_delta", "thinking": "hmm"}),
        sse(type="content_block_start", index=1, content_block={"type": "text", "text": ""}),
        sse(type="content_block_delta", index=1, delta={"type": "text_delta", "text": "Answer"}),
        sse(type="message_delta", usage={"output_tokens": 50}),
    ])
    r = p.result(0.0, 2.0)
    assert r.thinking_blocks == 1
    assert r.ttft_ms == pytest.approx(400.0)


def test_anthropic_error_event_raises():
    with pytest.raises(RuntimeError, match="overloaded"):
        AnthropicParser().feed(sse(type="error", error={"type": "overloaded_error", "message": "overloaded"}), 0.1)


def test_no_text_raises():
    with pytest.raises(RuntimeError):
        AnthropicParser().result(0.0, 1.0)


def test_openai_usage_chunk_and_fallback_to_chunks():
    p = OpenAIParser()
    feed(p, [
        sse(choices=[{"delta": {"role": "assistant"}}]),
        sse(choices=[{"delta": {"content": "a"}}]),
        sse(choices=[{"delta": {"content": "b"}}]),
        sse(choices=[], usage={"prompt_tokens": 20, "completion_tokens": 7}),
        "data: [DONE]",
    ])
    r = p.result(0.0, 1.0)
    assert (r.in_tokens, r.out_tokens) == (20, 7)
    q = OpenAIParser()
    feed(q, [sse(choices=[{"delta": {"content": "a"}}]), sse(choices=[{"delta": {"content": "b"}}])])
    assert q.result(0.0, 1.0).out_tokens == 2


def test_percentile_nearest_rank_and_slow_tail():
    assert percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50) == 5
    assert percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95) == 10
    s = slow_tail_pcts([float(i) for i in range(1, 101)])
    assert s["p50"] > s["p95"] > s["p99"]  # throughput tail is the slow end


def test_build_request_openai_and_anthropic(monkeypatch):
    from benchmarker.run_benchmarks import build_request

    monkeypatch.setenv("K", "secret")
    oa = {"provider": "openai", "model": "m", "base_url": "https://x/v1/", "api_key_env": "K",
          "max_tokens_param": "max_completion_tokens", "request_extra": {"reasoning_effort": "none"}}
    url, h, b = build_request(oa, "hi", 50)
    assert url == "https://x/v1/chat/completions" and h["Authorization"] == "Bearer secret"
    assert b["max_completion_tokens"] == 50 and b["reasoning_effort"] == "none" and b["stream_options"] == {"include_usage": True}
    an = {"provider": "anthropic", "model": "m", "base_url": "https://y", "api_key_env": "K",
          "request_extra": {"thinking": {"type": "disabled"}}}
    url, h, b = build_request(an, "hi", 50)
    assert url == "https://y/v1/messages" and h["x-api-key"] == "secret" and "anthropic-version" in h
    assert b["max_tokens"] == 50 and b["thinking"] == {"type": "disabled"} and "stream_options" not in b


def test_retry_after_parsing_and_rate_limiter():
    import asyncio
    import time

    from benchmarker.run_benchmarks import RateLimiter, retry_after_s

    assert retry_after_s("Please try again in 6s.") == 6
    assert retry_after_s("try again in 250ms") == 0.25
    assert retry_after_s("try again in 2m") == 120
    assert retry_after_s("no hint here", default=9) == 9

    async def go():
        rl = RateLimiter(600)  # 0.1 s gap
        t = time.monotonic()
        for _ in range(4):
            await rl.acquire()
        return time.monotonic() - t

    assert asyncio.run(go()) >= 0.29
    assert RateLimiter(0).gap == 0
