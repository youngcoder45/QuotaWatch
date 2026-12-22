import { describe, expect, it } from 'vitest';
import {
  SseUsageParser,
  estimateTokensFromChars,
  extractJsonUsage,
  finalizeUsage,
  parseJsonLoose,
  stripKeepAlives,
} from '../src/proxy/sse';

describe('DeepSeek keep-alive handling', () => {
  it('strips ": keep-alive" comments and blank lines before JSON parsing', () => {
    const body = '\n: keep-alive\n\n: keep-alive\n\n{"id":"x","usage":{"prompt_tokens":12,"completion_tokens":5}}';
    const parsed = parseJsonLoose(body);
    expect(parsed).toEqual({ id: 'x', usage: { prompt_tokens: 12, completion_tokens: 5 } });
    expect(stripKeepAlives(body)).toBe('{"id":"x","usage":{"prompt_tokens":12,"completion_tokens":5}}');
  });

  it('ignores keep-alive comments inside SSE streams without crashing', () => {
    const parser = new SseUsageParser();
    parser.feed(': keep-alive\n\n');
    parser.feed('\n\n');
    parser.feed('data: {"choices":[{"delta":{"content":"hi"}}]}\n\n');
    parser.feed(': keep-alive\n\n');
    parser.feed('data: {"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":2}}\n\n');
    parser.feed('data: [DONE]\n\n');
    parser.finish();
    expect(parser.usage.inputTokens).toBe(10);
    expect(parser.usage.outputTokens).toBe(2);
    expect(parser.usage.sawUsage).toBe(true);
    expect(parser.getOutputText()).toBe('hi');
  });

  it('returns null for garbage instead of throwing', () => {
    expect(parseJsonLoose(': keep-alive\n\nnot json')).toBeNull();
    expect(parseJsonLoose('')).toBeNull();
  });
});

describe('SSE token teeing: OpenAI Chat Completions', () => {
  it('parses content deltas and the final usage chunk with cached + reasoning tokens', () => {
    const parser = new SseUsageParser();
    parser.feed('data: {"id":"1","choices":[{"delta":{"content":"Hello "}}]}\n\n');
    parser.feed('data: {"id":"1","choices":[{"delta":{"content":"world"}}]}\n\ndata: {"choices":[],"usage":');
    parser.feed('{"prompt_tokens":100,"completion_tokens":20,"prompt_tokens_details":{"cached_tokens":30},"completion_tokens_details":{"reasoning_tokens":4}}}\n\n');
    parser.feed('data: [DONE]\n\n');
    parser.finish();
    expect(parser.usage.sawUsage).toBe(true);
    expect(parser.usage.inputTokens).toBe(100);
    expect(parser.usage.outputTokens).toBe(20);
    expect(parser.usage.cachedTokens).toBe(30);
    expect(parser.usage.reasoningTokens).toBe(4);
    expect(parser.getOutputText()).toBe('Hello world');
    const fin = finalizeUsage(parser.usage, 'request'.repeat(10), parser.getOutputText());
    expect(fin.estimated).toBe(false);
    expect(fin.usage.inputTokens).toBe(100);
  });
});

describe('SSE token teeing: Anthropic Messages', () => {
  it('reads message_start input/cache tokens and message_delta output tokens', () => {
    const parser = new SseUsageParser();
    parser.feed('event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":50,"cache_read_input_tokens":500,"cache_creation_input_tokens":20,"output_tokens":1}}}\n\n');
    parser.feed('event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hi"}}\n\n');
    parser.feed('event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":42}}\n\n');
    parser.feed('event: message_stop\ndata: {"type":"message_stop"}\n\n');
    parser.finish();
    // Cache-read tokens are tracked separately and never added to input tokens.
    expect(parser.usage.inputTokens).toBe(50);
    expect(parser.usage.cachedTokens).toBe(500);
    expect(parser.usage.cacheWriteTokens).toBe(20);
    expect(parser.usage.outputTokens).toBe(42);
    expect(parser.usage.sawUsage).toBe(true);
    const fin = finalizeUsage(parser.usage, 'x'.repeat(100), parser.getOutputText());
    expect(fin.estimated).toBe(false);
    expect(fin.usage.cachedTokens).toBe(500);
    expect(fin.usage.inputTokens).toBe(50);
  });

  it('extracts usage from a non-streaming Anthropic response', () => {
    const usage = extractJsonUsage({ content: [{ type: 'text', text: 'hello' }], usage: { input_tokens: 12, output_tokens: 8, cache_read_input_tokens: 40 } });
    expect(usage.inputTokens).toBe(12);
    expect(usage.outputTokens).toBe(8);
    expect(usage.cachedTokens).toBe(40);
    expect(usage.sawUsage).toBe(true);
  });
});

describe('SSE token teeing: OpenAI Responses API', () => {
  it('reads response.completed usage', () => {
    const parser = new SseUsageParser();
    parser.feed('event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"Hel"}\n\n');
    parser.feed('event: response.completed\ndata: {"type":"response.completed","response":{"usage":{"input_tokens":10,"output_tokens":5,"input_tokens_details":{"cached_tokens":2},"output_tokens_details":{"reasoning_tokens":1}}}}\n\n');
    parser.finish();
    expect(parser.usage).toMatchObject({ inputTokens: 10, outputTokens: 5, cachedTokens: 2, reasoningTokens: 1, sawUsage: true });
    expect(parser.getOutputText()).toBe('Hel');
  });
});

describe('SSE token teeing: Kilo fields', () => {
  it('captures microdollar cost, cache tokens, TTFT and BYOK', () => {
    const parser = new SseUsageParser();
    parser.feed('data: {"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":50,"cost_microdollars":1234,"cache_write_tokens":10,"cache_hit_tokens":20,"time_to_first_token":0.35,"is_byok":true}}\n\n');
    parser.finish();
    expect(parser.usage.costMicrodollars).toBe(1234);
    expect(parser.usage.costUsd).toBeCloseTo(0.001234, 8);
    expect(parser.usage.cacheWriteTokens).toBe(10);
    expect(parser.usage.cachedTokens).toBe(20);
    expect(parser.usage.ttftMs).toBe(350);
    expect(parser.usage.isByok).toBe(true);
  });
});

describe('Partial abort fallback (chars / 4)', () => {
  it('estimates tokens when a stream drops before the final usage chunk', () => {
    const parser = new SseUsageParser();
    // 400 chars of user input and an 8-char partial answer, no usage chunk arrives.
    parser.feed('data: {"choices":[{"delta":{"content":"partial!"}}]}\n\n');
    parser.finish();
    const fin = finalizeUsage(parser.usage, 'a'.repeat(400), parser.getOutputText(), { aborted: true });
    expect(fin.estimated).toBe(true);
    expect(fin.usage.inputTokens).toBe(100);
    expect(fin.usage.outputTokens).toBe(2);
    expect(estimateTokensFromChars(9)).toBe(3);
    expect(estimateTokensFromChars(0)).toBe(0);
  });

  it('estimates tokens for a completed stream that never sent usage', () => {
    const parser = new SseUsageParser();
    parser.feed('data: {"choices":[{"delta":{"content":"abcdefgh"}}]}\n\n');
    parser.finish();
    const fin = finalizeUsage(parser.usage, 'a'.repeat(40), parser.getOutputText());
    expect(fin.estimated).toBe(true);
    expect(fin.usage.inputTokens).toBe(10);
    expect(fin.usage.outputTokens).toBe(2);
  });
});
