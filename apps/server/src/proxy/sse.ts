import type { UsageNumbers } from '../providers/types';

export interface ParsedUsage extends UsageNumbers {
  costMicrodollars: number | null;
  costUsd: number | null;
  ttftMs: number | null;
  isByok: boolean | null;
  sawUsage: boolean;
}

function emptyUsage(): ParsedUsage {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cachedTokens: 0,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
    costMicrodollars: null,
    costUsd: null,
    ttftMs: null,
    isByok: null,
    sawUsage: false,
  };
}

export function estimateTokensFromChars(chars: number): number {
  if (!Number.isFinite(chars) || chars <= 0) return 0;
  return Math.ceil(chars / 4);
}

/** Remove SSE keep-alive comment lines and blank lines from a non-streaming body (DeepSeek). */
export function stripKeepAlives(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((line) => {
      const trimmed = line.trim();
      return trimmed !== '' && !trimmed.startsWith(':');
    })
    .join('\n');
}

/** Try to parse a JSON body that may contain leading/trailing DeepSeek keep-alive lines. */
export function parseJsonLoose(text: string): any {
  if (!text) return null;
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    const cleaned = stripKeepAlives(trimmed);
    if (!cleaned) return null;
    try {
      return JSON.parse(cleaned);
    } catch {
      return null;
    }
  }
}

function assignNumber(target: ParsedUsage, field: 'inputTokens' | 'outputTokens' | 'cachedTokens' | 'cacheWriteTokens' | 'reasoningTokens', value: unknown): void {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    target[field] = value;
  }
}

function applyKiloFields(obj: any, usage: ParsedUsage): void {
  if (!obj || typeof obj !== 'object') return;
  const micro = obj.cost_microdollars ?? obj.costMicrodollars;
  if (typeof micro === 'number' && Number.isFinite(micro)) {
    usage.costMicrodollars = micro;
    usage.costUsd = micro / 1_000_000;
  }
  const cost = obj.cost ?? obj.cost_usd;
  if (typeof cost === 'number' && Number.isFinite(cost) && usage.costUsd == null) {
    usage.costUsd = cost;
    usage.costMicrodollars = cost * 1_000_000;
  }
  if (typeof obj.cache_write_tokens === 'number') usage.cacheWriteTokens = obj.cache_write_tokens;
  if (typeof obj.cache_hit_tokens === 'number') usage.cachedTokens = obj.cache_hit_tokens;
  if (typeof obj.is_byok === 'boolean') usage.isByok = obj.is_byok;
  const ttft = obj.time_to_first_token ?? obj.ttft_ms;
  if (typeof ttft === 'number' && Number.isFinite(ttft) && ttft >= 0) {
    // Kilo reports seconds for time_to_first_token; accept ms if already large.
    usage.ttftMs = ttft < 10 ? Math.round(ttft * 1000) : Math.round(ttft);
  }
}

/** Apply a usage object from OpenAI Chat, OpenAI Responses, Anthropic, or Kilo. */
export function applyUsageObject(usageObj: any, usage: ParsedUsage): void {
  if (!usageObj || typeof usageObj !== 'object') return;
  let found = false;

  if (usageObj.prompt_tokens != null || usageObj.completion_tokens != null) {
    found = true;
    assignNumber(usage, 'inputTokens', usageObj.prompt_tokens);
    assignNumber(usage, 'outputTokens', usageObj.completion_tokens);
    assignNumber(usage, 'cachedTokens', usageObj.prompt_tokens_details?.cached_tokens);
    assignNumber(usage, 'reasoningTokens', usageObj.completion_tokens_details?.reasoning_tokens);
  }
  if (usageObj.input_tokens != null || usageObj.output_tokens != null) {
    found = true;
    assignNumber(usage, 'inputTokens', usageObj.input_tokens);
    assignNumber(usage, 'outputTokens', usageObj.output_tokens);
    assignNumber(usage, 'cachedTokens', usageObj.input_tokens_details?.cached_tokens);
    assignNumber(usage, 'reasoningTokens', usageObj.output_tokens_details?.reasoning_tokens);
  }
  if (usageObj.cache_read_input_tokens != null) {
    found = true;
    assignNumber(usage, 'cachedTokens', usageObj.cache_read_input_tokens);
  }
  if (usageObj.cache_creation_input_tokens != null) {
    found = true;
    assignNumber(usage, 'cacheWriteTokens', usageObj.cache_creation_input_tokens);
  }
  if (usageObj.cached_tokens != null) {
    found = true;
    assignNumber(usage, 'cachedTokens', usageObj.cached_tokens);
  }
  if (usageObj.cache_write_tokens != null) {
    found = true;
    assignNumber(usage, 'cacheWriteTokens', usageObj.cache_write_tokens);
  }
  if (usageObj.cache_hit_tokens != null) {
    found = true;
    assignNumber(usage, 'cachedTokens', usageObj.cache_hit_tokens);
  }
  applyKiloFields(usageObj, usage);
  if (found || usageObj.cost_microdollars != null || usageObj.cost != null) usage.sawUsage = true;
}

function extractTextFromContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  let out = '';
  for (const part of content) {
    if (typeof part === 'string') out += part;
    else if (part && typeof part === 'object') {
      const p = part as any;
      out += p.text ?? p.output_text ?? p.partial_json ?? p.thinking ?? '';
    }
  }
  return out;
}

/** Best-effort extraction of generated text from a response body (for token fallback). */
export function extractOutputTextFromJson(json: any): string {
  if (!json || typeof json !== 'object') return '';
  let text = '';
  if (Array.isArray(json.choices)) {
    for (const choice of json.choices) {
      if (!choice) continue;
      text += extractTextFromContent(choice.message?.content);
      text += extractTextFromContent(choice.delta?.content);
      if (typeof choice.text === 'string') text += choice.text;
    }
  }
  text += extractTextFromContent(json.content);
  if (typeof json.output_text === 'string') text += json.output_text;
  if (Array.isArray(json.output)) {
    for (const item of json.output) {
      if (!item) continue;
      text += extractTextFromContent(item.content);
      if (Array.isArray(item.content)) text += extractTextFromContent(item.content);
    }
  }
  if (typeof json.message?.content === 'string') text += json.message.content;
  return text;
}

/** Parse usage from a completed non-streaming JSON response. */
export function extractJsonUsage(json: any): ParsedUsage {
  const usage = emptyUsage();
  if (!json || typeof json !== 'object') return usage;
  // Responses API object has type "response" or a nested message.
  if (json.usage) applyUsageObject(json.usage, usage);
  if (json.response?.usage) applyUsageObject(json.response.usage, usage);
  if (json.message?.usage) applyUsageObject(json.message.usage, usage);
  applyKiloFields(json, usage);
  applyKiloFields(json.usage, usage);
  return usage;
}

interface SseEventTracker {
  eventName: string;
}

/**
 * Incremental SSE tee parser. Feed raw chunks as they arrive from upstream.
 * It never blocks the response path: the caller writes the same chunk to the client.
 */
export class SseUsageParser {
  private buffer = '';
  private tracker: SseEventTracker = { eventName: '' };
  private outputText = '';
  usage: ParsedUsage = emptyUsage();

  feed(chunk: Buffer | string): void {
    this.buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    let newlineIndex: number;
    while ((newlineIndex = this.buffer.indexOf('\n')) >= 0) {
      const rawLine = this.buffer.slice(0, newlineIndex);
      this.buffer = this.buffer.slice(newlineIndex + 1);
      this.consumeLine(rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine);
    }
  }

  private consumeLine(line: string): void {
    // DeepSeek and others send ": keep-alive" comments and blank lines. Ignore both.
    if (line === '' || line.trimStart().startsWith(':')) {
      this.tracker.eventName = '';
      return;
    }
    if (line.startsWith('event:')) {
      this.tracker.eventName = line.slice(6).trim();
      return;
    }
    if (line.startsWith('id:') || line.startsWith('retry:')) return;
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trimStart();
    if (!payload || payload === '[DONE]') return;
    let json: any;
    try {
      json = JSON.parse(payload);
    } catch {
      return;
    }
    this.consumeEvent(json, this.tracker.eventName);
  }

  private consumeEvent(json: any, eventName: string): void {
    if (!json || typeof json !== 'object') return;
    const type = String(json.type || eventName || '');

    // OpenAI Responses API: response.completed carries the final usage.
    if (type === 'response.completed' || type === 'response.incomplete' || json.response?.usage) {
      if (json.response?.usage) {
        applyUsageObject(json.response.usage, this.usage);
        applyKiloFields(json.response, this.usage);
      }
    }
    // Anthropic message_start / message_delta
    if (type === 'message_start' && json.message?.usage) {
      applyUsageObject(json.message.usage, this.usage);
      applyKiloFields(json.message, this.usage);
    }
    if (type === 'message_delta' && json.usage) {
      applyUsageObject(json.usage, this.usage);
    }
    if (type === 'message_start' && Array.isArray(json.message?.content)) {
      this.outputText += extractTextFromContent(json.message.content);
    }
    // OpenAI Chat Completions final chunk with usage (stream_options.include_usage)
    if (json.usage) {
      applyUsageObject(json.usage, this.usage);
    }
    applyKiloFields(json, this.usage);

    // Accumulate generated text for the chars/4 fallback.
    if (Array.isArray(json.choices)) {
      for (const choice of json.choices) {
        if (!choice) continue;
        this.outputText += extractTextFromContent(choice.delta?.content);
        this.outputText += extractTextFromContent(choice.delta?.reasoning_content);
        this.outputText += extractTextFromContent(choice.delta?.reasoning);
        this.outputText += extractTextFromContent(choice.message?.content);
        if (typeof choice.text === 'string') this.outputText += choice.text;
      }
    }
    if (type === 'content_block_delta') {
      const delta = json.delta;
      if (delta && typeof delta === 'object') {
        this.outputText += delta.text ?? delta.thinking ?? delta.partial_json ?? '';
      }
    }
    if (type === 'response.output_text.delta' && typeof json.delta === 'string') {
      this.outputText += json.delta;
    }
    if (type === 'content_block_start' && json.content_block?.text) {
      this.outputText += json.content_block.text;
    }
  }

  /** Flush remaining buffered bytes (a final line without a trailing newline). */
  finish(): void {
    if (this.buffer.trim()) {
      const line = this.buffer.replace(/\r$/, '');
      this.buffer = '';
      this.consumeLine(line);
    }
  }

  getOutputText(): string {
    return this.outputText;
  }
}

/** Build final usage numbers with the chars/4 fallback when the stream lacked a usage chunk. */
export function finalizeUsage(
  parsed: ParsedUsage,
  requestText: string,
  responseText: string,
  opts: { aborted?: boolean } = {},
): { usage: UsageNumbers; estimated: boolean; costMicrodollars: number | null; costUsd: number | null; ttftMs: number | null; isByok: boolean | null } {
  const needsFallback = !parsed.sawUsage || parsed.inputTokens === 0 || parsed.outputTokens === 0;
  let inputTokens = parsed.inputTokens;
  let outputTokens = parsed.outputTokens;
  let estimated = false;
  if (needsFallback) {
    // Fallback estimate for aborted streams or upstreams that omit usage.
    if (inputTokens === 0) inputTokens = estimateTokensFromChars(requestText.length);
    if (outputTokens === 0) outputTokens = estimateTokensFromChars(responseText.length);
    estimated = true;
  }
  const usage: UsageNumbers = {
    inputTokens,
    outputTokens,
    cachedTokens: parsed.cachedTokens,
    cacheWriteTokens: parsed.cacheWriteTokens,
    reasoningTokens: parsed.reasoningTokens,
  };
  return {
    usage,
    estimated,
    costMicrodollars: parsed.costMicrodollars,
    costUsd: parsed.costUsd,
    ttftMs: parsed.ttftMs,
    isByok: parsed.isByok,
  };
}
