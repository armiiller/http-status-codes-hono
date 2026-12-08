import { DurableObject } from "cloudflare:workers";
import type { DynamicConfig } from "./dynamicConfig";

// Endpoints that go this long without being served or edited are deleted.
export const DYNAMIC_TTL_MS = 30 * 24 * 60 * 60 * 1000;
// Serving an endpoint only pushes its expiry back once a day, so busy
// endpoints don't cost a storage write on every request.
const TTL_REFRESH_SLACK_MS = 24 * 60 * 60 * 1000;

export interface StoredEndpoint {
  config: DynamicConfig;
  tokenHash: string;
  createdAt: string;
  updatedAt: string;
}

// One instance per /dynamic/{ulid}, addressed by idFromName(ulid). Durable
// Objects give strongly consistent reads, so an edit applies to the very
// next request in every region (Workers KV can lag by up to ~60s).
export class DynamicEndpoint extends DurableObject<Env> {
  async load(): Promise<StoredEndpoint | undefined> {
    return this.ctx.storage.get<StoredEndpoint>("endpoint");
  }

  // Returns false (and writes nothing) if the endpoint already exists.
  async create(stored: StoredEndpoint): Promise<boolean> {
    if (await this.load()) return false;
    await this.save(stored);
    return true;
  }

  async save(stored: StoredEndpoint): Promise<void> {
    await this.ctx.storage.put("endpoint", stored);
    await this.ctx.storage.setAlarm(Date.now() + DYNAMIC_TTL_MS);
  }

  // Loads the config for serving and pushes back expiry if it's due.
  async hit(): Promise<DynamicConfig | undefined> {
    const stored = await this.load();
    if (!stored) return undefined;
    const alarm = await this.ctx.storage.getAlarm();
    if (alarm === null || alarm < Date.now() + DYNAMIC_TTL_MS - TTL_REFRESH_SLACK_MS) {
      await this.ctx.storage.setAlarm(Date.now() + DYNAMIC_TTL_MS);
    }
    return stored.config;
  }

  async destroy(): Promise<void> {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}
