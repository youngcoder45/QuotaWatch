import type { FastifyInstance } from 'fastify';
import type { Db } from '../db';
import { buildTelemetry, emitTelemetryNow } from '../engine/monitor';
import { bus } from '../lib/events';
import { requireAuth } from './auth';

export function registerStreamRoutes(app: FastifyInstance, db: Db): void {
  app.get('/api/stream', { preHandler: requireAuth(db) }, async (req, reply) => {
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 3000\n\n');

    const send = (event: string, data: unknown) => {
      if (res.writableEnded) return;
      try {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      } catch {
        /* ignore */
      }
    };

    try {
      send('telemetry', buildTelemetry(db));
    } catch {
      /* ignore */
    }

    const unsubscribe = bus.subscribe(send);
    const heartbeat = setInterval(() => {
      if (!res.writableEnded) res.write(`: ping ${Date.now()}\n\n`);
    }, 15_000);
    heartbeat.unref?.();

    const cleanup = () => {
      clearInterval(heartbeat);
      unsubscribe();
    };
    req.raw.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);
  });

  app.get('/api/telemetry', { preHandler: requireAuth(db) }, async () => {
    return buildTelemetry(db);
  });

  app.post('/api/telemetry/refresh', { preHandler: requireAuth(db) }, async () => {
    emitTelemetryNow(db);
    return { ok: true };
  });
}
