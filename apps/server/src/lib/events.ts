export interface BusClient {
  id: number;
  send: (event: string, data: unknown) => void;
}

/** Minimal SSE event bus. */
class EventBus {
  private clients = new Set<BusClient>();
  private nextId = 1;

  subscribe(send: (event: string, data: unknown) => void): () => void {
    const client: BusClient = { id: this.nextId++, send };
    this.clients.add(client);
    return () => {
      this.clients.delete(client);
    };
  }

  emit(event: string, data: unknown): void {
    for (const client of this.clients) {
      try {
        client.send(event, data);
      } catch {
        this.clients.delete(client);
      }
    }
  }

  count(): number {
    return this.clients.size;
  }

  closeAll(): void {
    for (const client of this.clients) {
      try {
        client.send('shutdown', {});
      } catch {
        /* ignore */
      }
    }
    this.clients.clear();
  }
}

export const bus = new EventBus();
