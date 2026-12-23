import { createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ProviderAccountRow } from '../db/schema';
import type { ClassifiedError, HeadersLike, ParsedLimitSignal, ProviderAdapter, UsageNumbers } from '../providers/types';
import { getAdapter, resolveUpstreamBase } from '../providers/registry';
import { decryptJson, safeEqual } from '../crypto/vault';
import { isLoopbackRequest } from '../lib/http';
import { safeFetch } from '../lib/safeFetch';
import { concurrency } from './concurrency';
import {
  SseUsageParser,
  estimateTokensFromChars,
  extractJsonUsage,
  extractOutputTextFromJson,
  finalizeUsage,
  parseJsonLoose,
} from './sse';
import { extractModelFromRequest, extractModelFromResponse } from '../lib/models';
import { computeCostUsd, findModelPrice, type ModelPrice } from '../lib/pricing';
import { pickRateLimitHeaders } from '../providers/parsers/headers';

export interface ProxyLogRecord {
  accountedCostUsd?: number | null;
  accountId: string;
  clientRequestId: string | null;
  model: string | null;
  endpoint: string;
  isStream: boolean;
  statusCode: number;
  errorClass: string;
  errorCode: string | null;
  errorMessage: string | null;
  retryAfterSec: number | null;
  isRetry: boolean;
  isEstimated: boolean;
  isAborted: boolean;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
  costUsd: number;
  costMicrodollars: number;
  neuronsEst: number;
  latencyMs: number;
  ttftMs: number | null;
  upstreamRequestId: string | null;
  rawHeadersJson: string;
  isByok: number;
  demo: number;
  createdAt: number;
}

export interface ProxyCompletionPayload {
  account: ProviderAccountRow;
  adapter: ProviderAdapter;
  log: ProxyLogRecord;
  signals: ParsedLimitSignal[];
  classified: ClassifiedError | null;
}

export interface ProxyDeps {
  getAccountBySlug: (slug: string) => ProviderAccountRow | null;
  getPriceTable: () => Record<string, ModelPrice>;
  handleRequestComplete: (payload: ProxyCompletionPayload) => Promise<void> | void;
}

interface RetryEntry {
  status: number;
  at: number;
}

const retryCache = new Map<string, RetryEntry>();
const STREAM_OPTIONS_ADAPTERS = new Set([
  'openai',
  'kilo',
  'groq',
  'sambanova',
  'openrouter',
  'deepseek',
  'opencode',
  'custom_openai',
  'ollama_cloud',
  'siliconflow',
  'mistral',
]);

function pruneRetryCache(now: number): void {
  for (const [key, entry] of retryCache) {
    if (now - entry.at > 15_000) retryCache.delete(key);
  }
}

setInterval(() => pruneRetryCache(Date.now()), 30_000).unref?.();

const PROXY_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

/** Inference access is separate from owner sessions and collector ingestion. */
export function proxyAuthorized(req: FastifyRequest, accountToken?: string): { ok: boolean; message?: string } {
  // Browser requests must never exercise stored inference credentials.
  if (req.headers.origin || req.headers['sec-fetch-site']) return { ok: false, message: 'Browser proxy requests are disabled.' };
  if (isLoopbackRequest(req) && process.env.QUOTAWATCH_ALLOW_LOCAL_PROXY === 'true' && !accountToken && !process.env.QUOTAWATCH_PROXY_TOKEN?.trim()) return { ok: true };
  const expected = accountToken || process.env.QUOTAWATCH_PROXY_TOKEN?.trim();
  if (!expected) {
    return { ok: false, message: 'Proxy access requires an account proxy token or QUOTAWATCH_PROXY_TOKEN.' };
  }
  const provided = String(req.headers['x-quotawatch-proxy-key'] || '');
  if (!provided || !safeEqual(expected, provided)) {
    return { ok: false, message: 'Invalid or missing x-quotawatch-proxy-key header.' };
  }
  return { ok: true };
}

function maxResponseBytes(): number {
  const mb = Number(process.env.QUOTAWATCH_PROXY_MAX_RESPONSE_MB || 50);
  return Math.max(1, Number.isFinite(mb) ? mb : 50) * 1024 * 1024;
}

const HOP_BY_HOP = new Set([
  'host',
  'content-length',
  'connection',
  'accept-encoding',
  'transfer-encoding',
  'upgrade',
  'keep-alive',
  'proxy-connection',
  'te',
  'trailer',
  'cookie',
  'content-encoding',
]);

/** Join a base URL with a proxy sub-path, avoiding duplicated version segments. */
export function joinUpstreamUrl(base: string, pathWithQuery: string): string {
  const cleanBase = base.replace(/\/+$/, '');
  const [pathPart, ...queryParts] = pathWithQuery.split('?');
  const query = queryParts.length ? `?${queryParts.join('?')}` : '';
  let p = pathPart.replace(/^\/+/, '');
  if (/^v\d+(?:beta\d*|alpha\d*)?(\/|$)/.test(p) && /\/v\d+(?:beta\d*|alpha\d*)?$/.test(cleanBase)) {
    p = p.replace(/^v\d+(?:beta\d*|alpha\d*)?\/?/, '');
  }
  return `${cleanBase}/${p}${query}`;
}

function accountLike(account: ProviderAccountRow) {
  let config: Record<string, any> = {};
  try {
    config = account.configJson ? JSON.parse(account.configJson) : {};
  } catch {
    config = {};
  }
  return {
    id: account.id,
    slug: account.slug,
    adapter_id: account.adapterId,
    label: account.label,
    base_url: account.baseUrl,
    region: account.region,
    currency: account.currency,
    tier_preset: account.tierPreset,
    key_type: account.keyType,
    project_group_id: account.projectGroupId,
    poll_interval_sec: account.pollIntervalSec,
    config,
    demo: account.demo,
  };
}

export function buildUpstreamHeaders(
  req: FastifyRequest,
  account: ProviderAccountRow,
  adapter: ProviderAdapter,
  secrets: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  const clientHeaders = req.headers;
  for (const [key, value] of Object.entries(clientHeaders)) {
    if (value == null) continue;
    const lower = key.toLowerCase();
    if (HOP_BY_HOP.has(lower) || lower.startsWith('x-quotawatch-')) continue;
    if (lower === 'authorization' || lower === 'x-api-key' || lower === 'x-goog-api-key') continue;
    out[key] = Array.isArray(value) ? value.join(', ') : String(value);
  }
  out['accept-encoding'] = 'identity';
  // The proxy uses its own User-Agent and forwards x-opencode-session untouched.
  out['user-agent'] = 'quotawatch-proxy/1.0';
  if (clientHeaders['x-opencode-session'] != null) {
    out['x-opencode-session'] = String(clientHeaders['x-opencode-session']);
  }

  let injected = false;
  if (adapter.injectAuthHeaders) {
    const before = Object.keys(out).length;
    adapter.injectAuthHeaders(out, secrets);
    if (Object.keys(out).length >= before) {
      // Some injectors set the same number of keys; detect by expected secret.
      injected = !!(secrets.apiKey || secrets.adminKey || secrets.token);
    }
  } else {
    const key =
      adapter.authType === 'admin_bearer'
        ? secrets.adminKey || secrets.apiKey || secrets.token
        : secrets.apiKey || secrets.token;
    switch (adapter.authType) {
      case 'bearer':
      case 'admin_bearer':
      case 'cloudflare_token':
        if (key) {
          out.Authorization = `Bearer ${key}`;
          injected = true;
        }
        break;
      case 'raw_header':
        if (key) {
          out.Authorization = key;
          injected = true;
        }
        break;
      case 'x_api_key':
        if (key) {
          out['x-api-key'] = key;
          injected = true;
        }
        break;
      case 'local_only':
      case 'none':
        break;
      default:
        break;
    }
  }

  if (!injected) {
    if (clientHeaders.authorization) out.Authorization = String(clientHeaders.authorization);
    if (clientHeaders['x-api-key']) out['x-api-key'] = String(clientHeaders['x-api-key']);
    if (clientHeaders['x-goog-api-key']) out['x-goog-api-key'] = String(clientHeaders['x-goog-api-key']);
  }
  if (adapter.id === 'anthropic' && !out['anthropic-version']) {
    out['anthropic-version'] = '2023-06-01';
  }
  return out;
}

function filteredResponseHeaders(upstreamHeaders: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  upstreamHeaders.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP.has(lower)) return;
    // Never forward upstream cookies onto the dashboard origin.
    if (lower === 'set-cookie' || lower === 'set-cookie2') return;
    out[key] = value;
  });
  return out;
}

function parseClientBody(rawBody: Buffer | undefined): { text: string; json: any; isJson: boolean } {
  if (!rawBody || rawBody.length === 0) return { text: '', json: null, isJson: false };
  const text = rawBody.toString('utf8');
  const json = parseJsonLoose(text);
  return { text, json, isJson: json != null && typeof json === 'object' };
}

/** Create the Fastify handler for /proxy/:slug/*. */
export function createProxyHandler(deps: ProxyDeps) {
  return async function proxyHandler(req: FastifyRequest, reply: FastifyReply): Promise<void> {
    const startedAt = Date.now();
    if (!PROXY_METHODS.has(req.method.toUpperCase())) {
      reply.code(405).send({ error: { message: `Method ${req.method} is not allowed on the proxy`, type: 'quotawatch_proxy_error' } });
      return;
    }
    const params = req.params as { slug?: string; '*': string };
    const slug = params.slug || '';
    const account = deps.getAccountBySlug(slug);
    if (!account) {
      reply.code(404).send({ error: { message: `Unknown provider slug "${slug}"`, type: 'quotawatch_proxy_error' } });
      return;
    }
    const secrets = decryptJson<Record<string, string>>(account.encryptedSecretsJson);
    const access = proxyAuthorized(req, secrets.proxyAccessToken);
    if (!access.ok) {
      reply.code(401).send({ error: { message: access.message, type: 'quotawatch_proxy_error' } });
      return;
    }
    if (!account.isEnabled) {
      reply.code(503).send({ error: { message: `Provider "${slug}" is paused`, type: 'quotawatch_proxy_error' } });
      return;
    }
    const adapter = getAdapter(account.adapterId);
    if (!adapter) {
      reply.code(500).send({ error: { message: `No adapter registered for "${account.adapterId}"`, type: 'quotawatch_proxy_error' } });
      return;
    }
    const base = resolveUpstreamBase(adapter, accountLike(account));
    if (!base) {
      reply.code(400).send({ error: { message: `Provider "${slug}" has no base URL`, type: 'quotawatch_proxy_error' } });
      return;
    }

    const rawUrl = req.raw.url || '/';
    const queryIndex = rawUrl.indexOf('?');
    const rawPath = queryIndex >= 0 ? rawUrl.slice(0, queryIndex) : rawUrl;
    const query = queryIndex >= 0 ? rawUrl.slice(queryIndex) : '';
    const prefix = `/proxy/${slug}`;
    let subPath = rawPath.startsWith(prefix) ? rawPath.slice(prefix.length) : rawPath;
    if (!subPath.startsWith('/')) subPath = `/${subPath}`;
    subPath = subPath || '/';
    const upstreamUrl = joinUpstreamUrl(base, `${subPath}${query}`);
    let normalizedPath: string;
    try {
      normalizedPath = decodeURIComponent(new URL(subPath, 'https://path.invalid').pathname);
      if (normalizedPath.includes('%') || normalizedPath.includes('\\')) throw new Error('Ambiguous path');
      normalizedPath = new URL(normalizedPath, 'https://path.invalid').pathname.replace(/^\/v\d+(?:beta\d*|alpha\d*)?(?=\/)/, '');
    } catch {
      reply.code(400).send({ error: { message: 'Invalid proxy path', type: 'quotawatch_proxy_error' } });
      return;
    }
    const configuredPaths = accountLike(account).config.proxyAllowedPaths;
    const paths = Array.isArray(configuredPaths) ? configuredPaths : ['/chat/completions', '/responses', '/messages', '/complete', '/embeddings', '/audio', '/images', '/models'];
    const inferencePath = paths.some((p: unknown) => typeof p === 'string' && p.startsWith('/') && (normalizedPath === p || normalizedPath.startsWith(p.replace(/\/$/, '') + '/'))) ||
      adapter.id === 'cloudflare' && /^\/accounts\/[^/]+\/ai\/run\//.test(normalizedPath);
    if (!inferencePath || !['GET', 'POST', 'HEAD'].includes(req.method)) {
      reply.code(403).send({ error: { message: 'This path or method is outside the configured inference surface.', type: 'quotawatch_proxy_error' } });
      return;
    }


    const rawBody = Buffer.isBuffer(req.body)
      ? req.body
      : typeof req.body === 'string'
        ? Buffer.from(req.body)
        : req.body
          ? Buffer.from(JSON.stringify(req.body))
          : undefined;
    const parsedBody = parseClientBody(rawBody);
    let bodyJson = parsedBody.json;
    let model = extractModelFromRequest(bodyJson, subPath, adapter.id);
    const isJsonRequest = parsedBody.isJson;
    const contentType = String(req.headers['content-type'] || '');

    // Optionally inject stream_options.include_usage for OpenAI-compatible streams.
    let injectedStreamOptions = false;
    let sendBody: string | Buffer | undefined = rawBody;
    if (
      isJsonRequest &&
      bodyJson &&
      bodyJson.stream === true &&
      STREAM_OPTIONS_ADAPTERS.has(adapter.id) &&
      !(bodyJson.stream_options && bodyJson.stream_options.include_usage === true)
    ) {
      bodyJson = {
        ...bodyJson,
        stream_options: { ...(bodyJson.stream_options || {}), include_usage: true },
      };
      sendBody = JSON.stringify(bodyJson);
      injectedStreamOptions = true;
    }

    const outHeaders = buildUpstreamHeaders(req, account, adapter, secrets);
    const headersForSignals: HeadersLike = outHeaders;
    const clientRequestId = req.headers['x-quotawatch-attempt-id'] ? 'qw-attempt:' + String(req.headers['x-quotawatch-attempt-id']) : (req.headers['x-quotawatch-id'] as string | undefined) || bodyJson?.client_request_id || null;
    const method = req.method.toUpperCase();
    const bodyText = rawBody ? rawBody.toString('utf8') : '';
    const payloadHash = createHash('sha256')
      .update(method)
      .update('|')
      .update(`${subPath}${query}`)
      .update('|')
      .update(sendBody ? (Buffer.isBuffer(sendBody) ? sendBody : Buffer.from(String(sendBody))) : Buffer.alloc(0))
      .digest('hex');
    const nowForRetry = Date.now();
    pruneRetryCache(nowForRetry);
    const retryKey = `${account.id}:${payloadHash}`;
    const previous = retryCache.get(retryKey);
    const isRetry = !!(
      previous &&
      nowForRetry - previous.at <= 10_000 &&
      (previous.status === 429 || previous.status >= 500)
    );

    const controller = new AbortController();
    const requestTimeout = setTimeout(() => controller.abort(), 300_000);
    requestTimeout.unref();
    let clientAborted = false;
    let responseFinished = false;
    const onClose = () => {
      if (!responseFinished) {
        clientAborted = true;
        controller.abort();
      }
    };
    reply.raw.on('close', onClose);

    concurrency.increment(account.id, model || '*');
    let decremented = false;
    const releaseConcurrency = () => {
      if (!decremented) {
        decremented = true;
        concurrency.decrement(account.id, model || '*');
      }
    };

    let statusCode = 0;
    let upstreamRequestId: string | null = null;
    let responseHeaders: Record<string, string> = {};
    let ttftMs: number | null = null;
    let usageNumbers: UsageNumbers = { inputTokens: 0, outputTokens: 0, cachedTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 };
    let estimated = false;
    let costUsdOverride: number | null = null;
    let costMicroOverride: number | null = null;
    let isByok = false;
    let isStream = false;
    let errorBody: unknown = null;
    let errorText = '';
    let parsedSignals: ParsedLimitSignal[] = [];
    let classified: ClassifiedError | null = null;

    const sendBodyForFetch = (): any => {
      if (method === 'GET' || method === 'HEAD') return undefined;
      if (sendBody == null) return undefined;
      return sendBody as any;
    };

    const doFetch = () =>
      safeFetch(upstreamUrl, {
        method,
        headers: outHeaders,
        body: sendBodyForFetch(),
        redirect: 'manual',
        signal: controller.signal,
      });

    try {
      let upstreamRes: Response;
      try {
        upstreamRes = await doFetch();
      } catch (error: any) {
        if (clientAborted) throw error;
        const message = `Upstream fetch failed: ${String(error?.message || error)}`;
        const finishedAt = Date.now();
        responseFinished = true;
        releaseConcurrency();
        const log = buildLog({
          account,
          redactValues: Object.entries(outHeaders).filter(([key]) => /authorization|api[-_]?key/i.test(key)).map(([, value]) => value.replace(/^Bearer /i, '')),
          startedAt,
          finishedAt,
          model,
          endpoint: subPath,
          isStream: false,
          statusCode: 502,
          errorClass: 'upstream',
          errorCode: 'proxy_fetch_failed',
          errorMessage: message,
          retryAfterSec: null,
          isRetry,
          isEstimated: false,
          isAborted: false,
          usage: usageNumbers,
          costUsd: 0,
          costMicrodollars: 0,
          neuronsEst: 0,
          ttftMs: null,
          upstreamRequestId: null,
          headers: {},
          isByok: false,
          clientRequestId,
        });
        await deps.handleRequestComplete({ account, adapter, log, signals: [], classified: null });
        if (!reply.sent) reply.code(502).send({ error: { message, type: 'quotawatch_proxy_error' } });
        return;
      }

      statusCode = upstreamRes.status;
      // Retry once without injected stream_options if the upstream rejects the field.
      if (injectedStreamOptions && statusCode === 400) {
        const errCopy = await upstreamRes.clone().text();
        if (/stream_options|include_usage/i.test(errCopy)) {
          try {
            await upstreamRes.body?.cancel();
          } catch {
            /* ignore */
          }
          bodyJson = parsedBody.json;
          sendBody = rawBody;
          injectedStreamOptions = false;
          upstreamRes = await doFetch();
          statusCode = upstreamRes.status;
        }
      }

      responseHeaders = filteredResponseHeaders(upstreamRes.headers);
      upstreamRequestId =
        upstreamRes.headers.get('request-id') || upstreamRes.headers.get('x-request-id') || null;
      const upstreamContentType = upstreamRes.headers.get('content-type') || '';
      isStream = upstreamContentType.includes('text/event-stream');
      const requestBodyForEstimate = bodyText;

      if (statusCode >= 400) {
        // Error response: collect body for classification, then forward it.
        errorText = await upstreamRes.text();
        errorBody = parseJsonLoose(errorText) ?? errorText;
        const responseText = extractOutputTextFromJson(errorBody);
        const jsonUsage = extractJsonUsage(errorBody);
        if (jsonUsage.sawUsage) {
          const fin = finalizeUsage(jsonUsage, requestBodyForEstimate, responseText);
          usageNumbers = fin.usage;
          estimated = fin.estimated;
          costMicrodollarsFrom(fin);
        }
        classified = adapter.classifyError(statusCode, errorBody, upstreamRes.headers);
        parsedSignals = safeParseHeaders(adapter, upstreamRes.headers, model, statusCode, errorBody, accountLike(account));
        responseFinished = true;
        // Forward the error body exactly as received.
        for (const [k, v] of Object.entries(responseHeaders)) reply.header(k, v);
        reply.code(statusCode).send(errorText);
      } else if (isStream) {
        // Stream tee: forward every chunk immediately while parsing SSE on the side.
        reply.hijack();
        reply.raw.writeHead(statusCode, responseHeaders);
        reply.raw.flushHeaders?.();
        const parser = new SseUsageParser();
        const reader = upstreamRes.body?.getReader();
        let abortedStream = false;
        let streamError: string | null = null;
        if (reader) {
          try {
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value && value.length > 0) {
                if (ttftMs == null) ttftMs = Date.now() - startedAt;
                const chunk = Buffer.from(value);
                parser.feed(chunk);
                if (!reply.raw.writableEnded && !clientAborted) {
                  const ok = reply.raw.write(chunk);
                  if (!ok) {
                    await new Promise<void>((resolve) => {
                      const onDrain = () => resolve();
                      reply.raw.once('drain', onDrain);
                      reply.raw.once('close', onDrain);
                    });
                  }
                }
              }
            }
          } catch (error: any) {
            abortedStream = true;
            if (!clientAborted) {
              streamError = String(error?.message || error).slice(0, 500);
            }
          }
        }
        parser.finish();
        responseFinished = true;
        if (!reply.raw.writableEnded) reply.raw.end();
        const fin = finalizeUsage(parser.usage, requestBodyForEstimate, parser.getOutputText(), { aborted: abortedStream || clientAborted });
        usageNumbers = fin.usage;
        estimated = fin.estimated;
        ttftMs = fin.ttftMs ?? ttftMs;
        isByok = fin.isByok === true;
        costUsdOverride = fin.costUsd;
        costMicroOverride = fin.costMicrodollars;
        parsedSignals = safeParseHeaders(adapter, upstreamRes.headers, model, statusCode, null, accountLike(account));
        if (streamError) {
          classified = { ...(classified || adapter.classifyError(statusCode, null, upstreamRes.headers)), class: 'upstream', code: 'upstream_stream', message: `Upstream stream error: ${streamError}` };
        }
      } else {
        // Non-streaming response: collect, parse usage, then send the exact bytes.
        const limitBytes = maxResponseBytes();
        const declaredLength = Number(upstreamRes.headers.get('content-length') || 0);
        if (declaredLength > limitBytes) {
          try {
            await upstreamRes.body?.cancel();
          } catch {
            /* ignore */
          }
          throw new Error(`Upstream response is larger than ${Math.round(limitBytes / 1024 / 1024)} MB`);
        }
        const buffer = Buffer.from(await upstreamRes.arrayBuffer());
        if (buffer.length > limitBytes) {
          throw new Error(`Upstream response is larger than ${Math.round(limitBytes / 1024 / 1024)} MB`);
        }
        const text = buffer.toString('utf8');
        let json = parseJsonLoose(text);
        if (!model && json) model = extractModelFromResponse(json);
        const responseText = extractOutputTextFromJson(json);
        const jsonUsage = extractJsonUsage(json);
        if (jsonUsage.sawUsage) {
          const fin = finalizeUsage(jsonUsage, requestBodyForEstimate, responseText);
          usageNumbers = fin.usage;
          estimated = fin.estimated;
          isByok = fin.isByok === true;
          costUsdOverride = fin.costUsd;
          costMicroOverride = fin.costMicrodollars;
        } else {
          const fin = finalizeUsage(jsonUsage, requestBodyForEstimate, responseText);
          usageNumbers = fin.usage;
          estimated = fin.estimated;
        }
        parsedSignals = safeParseHeaders(adapter, upstreamRes.headers, model, statusCode, json, accountLike(account));
        responseFinished = true;
        for (const [k, v] of Object.entries(responseHeaders)) reply.header(k, v);
        reply.code(statusCode).send(buffer);
      }

      // Cost / neurons (always estimated unless upstream reported cost).
      let costKnown = costUsdOverride != null;
      let costUsd: number;
      let costMicrodollars: number;
      if (costUsdOverride != null) {
        costUsd = costUsdOverride;
        costMicrodollars = costMicroOverride ?? costUsd * 1_000_000;
      } else {
        const estimatedByAdapter = adapter.estimateCostUsd
          ? adapter.estimateCostUsd(usageNumbers, model, accountLike(account), Date.now())
          : null;
        costKnown = estimatedByAdapter != null || findModelPrice(deps.getPriceTable(), model).priceKey != null;
        costUsd =
          estimatedByAdapter != null
            ? estimatedByAdapter
            : computeCostUsd(usageNumbers, findModelPrice(deps.getPriceTable(), model));
        costMicrodollars = costUsd * 1_000_000;
      }
      const neuronsEst = adapter.estimateNeurons
        ? adapter.estimateNeurons(usageNumbers, model, accountLike(account)) ?? 0
        : 0;

      // Remember 429 / 5xx for double-count / retry detection.
      if (statusCode === 429 || statusCode >= 500) {
        retryCache.set(retryKey, { status: statusCode, at: Date.now() });
      } else {
        retryCache.delete(retryKey);
      }

      releaseConcurrency();
      const finishedAt = Date.now();
      const log = buildLog({
        account,
        redactValues: Object.entries(outHeaders).filter(([key]) => /authorization|api[-_]?key/i.test(key)).map(([, value]) => value.replace(/^Bearer /i, '')),
        startedAt,
        finishedAt,
        model,
        endpoint: subPath,
        isStream,
        statusCode,
        errorClass: classified?.class ?? 'none',
        errorCode: classified?.code ?? null,
        errorMessage: classified?.message ?? null,
        retryAfterSec: classified?.retryAfterSec ?? null,
        isRetry,
        isEstimated: estimated,
        isAborted: clientAborted,
        usage: usageNumbers,
        costUsd,
        costMicrodollars,
        neuronsEst,
        ttftMs,
        upstreamRequestId,
        headers: pickRateLimitHeaders(upstreamRes.headers),
        isByok,
        clientRequestId,
      });
      log.accountedCostUsd = costKnown ? costUsd : null;
      await deps.handleRequestComplete({ account, adapter, log, signals: parsedSignals, classified });
    } catch (error: any) {
      releaseConcurrency();
      if (clientAborted && !responseFinished) {
        // Client disconnected before upstream headers: record the aborted request.
        responseFinished = true;
        const finishedAt = Date.now();
        const log = buildLog({
          account,
          redactValues: Object.entries(outHeaders).filter(([key]) => /authorization|api[-_]?key/i.test(key)).map(([, value]) => value.replace(/^Bearer /i, '')),
          startedAt,
          finishedAt,
          model,
          endpoint: subPath,
          isStream: false,
          statusCode: 499,
          errorClass: 'client_abort',
          errorCode: 'client_aborted',
          errorMessage: 'Client disconnected before the upstream response started',
          retryAfterSec: null,
          isRetry,
          isEstimated: false,
          isAborted: true,
          usage: usageNumbers,
          costUsd: 0,
          costMicrodollars: 0,
          neuronsEst: 0,
          ttftMs: null,
          upstreamRequestId: null,
          headers: {},
          isByok: false,
          clientRequestId,
        });
        try {
          await deps.handleRequestComplete({ account, adapter, log, signals: [], classified: null });
        } catch {
          /* ignore logging errors */
        }
        return;
      }
      responseFinished = true;
      if (!reply.sent && !reply.raw.headersSent) {
        reply.code(502).send({ error: { message: `Proxy error: ${String(error?.message || error)}`, type: 'quotawatch_proxy_error' } });
      }
    } finally {
      releaseConcurrency();
      clearTimeout(requestTimeout);
      reply.raw.removeListener('close', onClose);
    }
  };
}

function costMicrodollarsFrom(fin: { costMicrodollars: number | null; costUsd: number | null }) {
  return fin.costMicrodollars ?? (fin.costUsd != null ? fin.costUsd * 1_000_000 : null);
}

function safeParseHeaders(
  adapter: ProviderAdapter,
  headers: Headers,
  model: string,
  status: number,
  body: unknown,
  account: ReturnType<typeof accountLike>,
): ParsedLimitSignal[] {
  try {
    return adapter.parseResponseHeaders(headers, model, status, body, account);
  } catch {
    return [];
  }
}

function buildLog(input: {
  redactValues?: string[];
  account: ProviderAccountRow;
  startedAt: number;
  finishedAt: number;
  model: string;
  endpoint: string;
  isStream: boolean;
  statusCode: number;
  errorClass: string;
  errorCode: string | null;
  errorMessage: string | null;
  retryAfterSec: number | null;
  isRetry: boolean;
  isEstimated: boolean;
  isAborted: boolean;
  usage: UsageNumbers;
  costUsd: number;
  costMicrodollars: number;
  neuronsEst: number;
  ttftMs: number | null;
  upstreamRequestId: string | null;
  headers: Record<string, string>;
  isByok: boolean;
  clientRequestId: string | null;
}): ProxyLogRecord {
  let safeMessage = input.errorMessage || '';
  for (const value of [...Object.values(decryptJson<Record<string, string>>(input.account.encryptedSecretsJson)), ...(input.redactValues || [])]) {
    if (value) safeMessage = safeMessage.replaceAll(value, '[redacted]');
  }
  return {
    accountId: input.account.id,
    clientRequestId: input.clientRequestId,
    model: input.model || null,
    endpoint: input.endpoint,
    isStream: input.isStream,
    statusCode: input.statusCode,
    errorClass: input.errorClass,
    errorCode: input.errorCode,
    errorMessage: safeMessage ? safeMessage.slice(0, 1000) : null,
    retryAfterSec: input.retryAfterSec ?? null,
    isRetry: input.isRetry,
    isEstimated: input.isEstimated,
    isAborted: input.isAborted,
    inputTokens: Math.round(input.usage.inputTokens || 0),
    outputTokens: Math.round(input.usage.outputTokens || 0),
    cachedTokens: Math.round(input.usage.cachedTokens || 0),
    cacheWriteTokens: Math.round(input.usage.cacheWriteTokens || 0),
    reasoningTokens: Math.round(input.usage.reasoningTokens || 0),
    costUsd: Number.isFinite(input.costUsd) ? input.costUsd : 0,
    costMicrodollars: Number.isFinite(input.costMicrodollars) ? input.costMicrodollars : 0,
    neuronsEst: Number.isFinite(input.neuronsEst) ? input.neuronsEst : 0,
    latencyMs: Math.max(0, input.finishedAt - input.startedAt),
    ttftMs: input.ttftMs,
    upstreamRequestId: input.upstreamRequestId,
    rawHeadersJson: JSON.stringify(input.headers || {}),
    isByok: input.isByok ? 1 : 0,
    demo: 0,
    createdAt: input.finishedAt,
  };
}

export { estimateTokensFromChars, parseJsonLoose };
