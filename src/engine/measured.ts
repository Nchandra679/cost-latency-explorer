/**
 * Limits of what the benchmark actually measured. Beyond these, latency is extrapolated:
 * output length (tokens/sec is applied to whatever length the visitor picks) and input length
 * (time to first token is the measured value, which plateaus). Keep in sync with
 * benchmarker/prompts.jsonl and pricing_config.json (max_output_tokens).
 */
export const MEASURED_MAX_OUTPUT_TOKENS = 300
export const MEASURED_MAX_INPUT_TOKENS = 2400
