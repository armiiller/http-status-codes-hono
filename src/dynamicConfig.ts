export const MAX_DYNAMIC_DELAY_MS = 30_000;
export const MAX_DYNAMIC_BODY_BYTES = 64 * 1024;
export const MAX_DYNAMIC_HEADERS = 50;

export interface DynamicConfig {
  status: number;
  delayMs: number;
  headers: Record<string, string>;
  // null means "use the status code's reason phrase", like /:code does.
  body: string | null;
  // Fraction of requests (0–1) answered with failureStatus instead of status.
  failureRate: number;
  failureStatus: number;
}

export const DEFAULT_DYNAMIC_CONFIG: DynamicConfig = {
  status: 200,
  delayMs: 0,
  headers: {},
  body: null,
  failureRate: 0,
  failureStatus: 500,
};

const KNOWN_KEYS = new Set(Object.keys(DEFAULT_DYNAMIC_CONFIG));

export type ParseResult = { ok: true; config: DynamicConfig } | { ok: false; error: string };

// Validates a (possibly partial) config object and merges it over `base`.
// PUT passes the defaults as base (full replace); PATCH passes the current config.
export function parseDynamicConfig(input: unknown, base: DynamicConfig): ParseResult {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "config must be a JSON object" };
  }
  const raw = input as Record<string, unknown>;

  const unknown = Object.keys(raw).filter((key) => !KNOWN_KEYS.has(key));
  if (unknown.length > 0) {
    return { ok: false, error: `unknown field(s): ${unknown.join(", ")}` };
  }

  const config: DynamicConfig = { ...base, headers: { ...base.headers } };

  if (raw.status !== undefined) {
    const error = checkStatus("status", raw.status);
    if (error) return { ok: false, error };
    config.status = raw.status as number;
  }

  if (raw.failureStatus !== undefined) {
    const error = checkStatus("failureStatus", raw.failureStatus);
    if (error) return { ok: false, error };
    config.failureStatus = raw.failureStatus as number;
  }

  if (raw.delayMs !== undefined) {
    const value = raw.delayMs;
    if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > MAX_DYNAMIC_DELAY_MS) {
      return { ok: false, error: `delayMs must be an integer from 0 to ${MAX_DYNAMIC_DELAY_MS}` };
    }
    config.delayMs = value as number;
  }

  if (raw.failureRate !== undefined) {
    const value = raw.failureRate;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
      return { ok: false, error: "failureRate must be a number from 0 to 1" };
    }
    config.failureRate = value;
  }

  if (raw.body !== undefined) {
    const value = raw.body;
    if (value !== null && typeof value !== "string") {
      return { ok: false, error: "body must be a string or null" };
    }
    if (typeof value === "string" && new TextEncoder().encode(value).byteLength > MAX_DYNAMIC_BODY_BYTES) {
      return { ok: false, error: `body must be at most ${MAX_DYNAMIC_BODY_BYTES} bytes` };
    }
    config.body = value;
  }

  if (raw.headers !== undefined) {
    const value = raw.headers;
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return { ok: false, error: "headers must be an object of header names to string values" };
    }
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length > MAX_DYNAMIC_HEADERS) {
      return { ok: false, error: `headers may have at most ${MAX_DYNAMIC_HEADERS} entries` };
    }
    const headers: Record<string, string> = {};
    for (const [name, headerValue] of entries) {
      if (typeof headerValue !== "string") {
        return { ok: false, error: `header ${name} must have a string value` };
      }
      try {
        new Headers([[name, headerValue]]);
      } catch {
        return { ok: false, error: `invalid header: ${name}` };
      }
      headers[name] = headerValue;
    }
    config.headers = headers;
  }

  return { ok: true, config };
}

function checkStatus(field: string, value: unknown): string | null {
  if (!Number.isInteger(value) || (value as number) < 200 || (value as number) > 599) {
    // The Fetch API can't send a final 1xx response, so they're excluded here.
    return `${field} must be an integer from 200 to 599`;
  }
  return null;
}
