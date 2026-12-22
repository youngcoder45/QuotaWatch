import type { FastifyInstance } from 'fastify';
import type { Db } from '../db';
import { getSqlite } from '../db';
import { requireAuth } from './auth';
import { asNumber } from '../lib/http';

interface LogFilters {
  where: string;
  params: any[];
}

function buildFilters(query: Record<string, string | undefined>): LogFilters {
  const clauses: string[] = ['1=1'];
  const params: any[] = [];
  if (query.accountId) {
    clauses.push('account_id = ?');
    params.push(query.accountId);
  }
  if (query.model) {
    clauses.push('model LIKE ?');
    params.push(`%${query.model}%`);
  }
  if (query.status) {
    clauses.push('status_code = ?');
    params.push(asNumber(query.status, 0));
  }
  if (query.errorClass) {
    clauses.push('error_class = ?');
    params.push(query.errorClass);
  }
  if (query.estimated === 'true' || query.estimated === '1') clauses.push('is_estimated = 1');
  if (query.estimated === 'false' || query.estimated === '0') clauses.push('is_estimated = 0');
  if (query.isRetry === 'true' || query.isRetry === '1') clauses.push('is_retry = 1');
  if (query.isRetry === 'false' || query.isRetry === '0') clauses.push('is_retry = 0');
  if (query.isStream === 'true' || query.isStream === '1') clauses.push('is_stream = 1');
  if (query.isStream === 'false' || query.isStream === '0') clauses.push('is_stream = 0');
  if (query.from) {
    clauses.push('created_at >= ?');
    params.push(asNumber(query.from, 0));
  }
  if (query.to) {
    clauses.push('created_at <= ?');
    params.push(asNumber(query.to, Date.now()));
  }
  return { where: clauses.join(' AND '), params };
}

function mapLogRow(row: any) {
  let rawHeaders: Record<string, string> = {};
  try {
    rawHeaders = JSON.parse(row.raw_headers_json || '{}');
  } catch {
    rawHeaders = {};
  }
  // Raw SQLite rows use snake_case column names; return the camelCase API shape the UI expects.
  return {
    id: row.id,
    accountId: row.account_id,
    clientRequestId: row.client_request_id,
    model: row.model,
    endpoint: row.endpoint,
    isStream: !!row.is_stream,
    statusCode: row.status_code,
    errorClass: row.error_class || 'none',
    errorCode: row.error_code,
    errorMessage: row.error_message,
    retryAfterSec: row.retry_after_sec,
    isRetry: !!row.is_retry,
    isEstimated: !!row.is_estimated,
    isAborted: !!row.is_aborted,
    inputTokens: row.input_tokens ?? 0,
    outputTokens: row.output_tokens ?? 0,
    cachedTokens: row.cached_tokens ?? 0,
    cacheWriteTokens: row.cache_write_tokens ?? 0,
    reasoningTokens: row.reasoning_tokens ?? 0,
    costUsd: row.cost_usd ?? 0,
    costMicrodollars: row.cost_microdollars ?? 0,
    neuronsEst: row.neurons_est ?? 0,
    latencyMs: row.latency_ms ?? 0,
    ttftMs: row.ttft_ms,
    upstreamRequestId: row.upstream_request_id,
    rawHeaders,
    isByok: !!row.is_byok,
    demo: !!row.demo,
    createdAt: row.created_at,
  };
}

function csvEscape(value: unknown): string {
  if (value == null) return '';
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function registerLogRoutes(app: FastifyInstance, db: Db): void {
  const auth = { preHandler: requireAuth(db) };

  app.get('/api/logs', auth, async (req) => {
    const query = req.query as Record<string, string | undefined>;
    const limit = Math.min(1000, Math.max(1, asNumber(query.limit, 100)));
    const offset = Math.max(0, asNumber(query.offset, 0));
    const sqlite = getSqlite();
    const { where, params } = buildFilters(query);
    const totalRow = sqlite.prepare(`SELECT COUNT(*) as c FROM request_logs WHERE ${where}`).get(...params) as { c: number };
    const rows = sqlite
      .prepare(`SELECT * FROM request_logs WHERE ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as any[];
    return { logs: rows.map(mapLogRow), total: totalRow?.c ?? 0, limit, offset };
  });

  app.get('/api/logs/:id', auth, async (req, reply) => {
    const { id } = req.params as { id: string };
    const row = getSqlite().prepare('SELECT * FROM request_logs WHERE id = ?').get(asNumber(id, -1)) as any;
    if (!row) return reply.code(404).send({ error: 'not_found', message: 'Log entry not found.' });
    return { log: mapLogRow(row) };
  });

  app.get('/api/logs/export', auth, async (req, reply) => {
    const query = req.query as Record<string, string | undefined>;
    const format = (query.format || 'csv').toLowerCase();
    const sqlite = getSqlite();
    const { where, params } = buildFilters(query);
    const rows = sqlite
      .prepare(`SELECT * FROM request_logs WHERE ${where} ORDER BY created_at DESC, id DESC LIMIT 5000`)
      .all(...params) as any[];
    const mapped = rows.map(mapLogRow);
    if (format === 'json') {
      reply.header('Content-Disposition', 'attachment; filename="quotawatch-logs.json"').type('application/json');
      return reply.send(JSON.stringify({ exportedAt: new Date().toISOString(), count: mapped.length, logs: mapped }, null, 2));
    }
    const columns = [
      'id', 'createdAt', 'accountId', 'model', 'endpoint', 'isStream', 'statusCode', 'errorClass', 'errorCode',
      'retryAfterSec', 'isRetry', 'isEstimated', 'isAborted', 'inputTokens', 'outputTokens', 'cachedTokens',
      'cacheWriteTokens', 'reasoningTokens', 'costUsd', 'costMicrodollars', 'neuronsEst', 'latencyMs', 'ttftMs',
      'upstreamRequestId', 'clientRequestId', 'isByok', 'demo', 'errorMessage',
    ];
    const lines = [columns.join(',')];
    for (const row of mapped) {
      lines.push(columns.map((c) => csvEscape((row as any)[c])).join(','));
    }
    reply.header('Content-Disposition', 'attachment; filename="quotawatch-logs.csv"').type('text/csv; charset=utf-8');
    return reply.send(lines.join('\n'));
  });
}
