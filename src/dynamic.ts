import { Hono, type Context } from "hono";
import { DEFAULT_DYNAMIC_CONFIG, parseDynamicConfig } from "./dynamicConfig";
import type { StoredEndpoint } from "./dynamicEndpoint";
import { createDynamicId, DYNAMIC_ID_PATTERN, verifyDynamicId } from "./dynamicId";
import { renderDynamicEditPage, renderDynamicIndexPage, renderDynamicNotFoundPage } from "./dynamicPages";
import { buildStatusResponse } from "./statusResponse";
import { randomToken, sha256Hex, sleep } from "./utils";

type AppEnv = { Bindings: Env };

const dynamic = new Hono<AppEnv>();

const ID = `:id{${DYNAMIC_ID_PATTERN}}`;

function stubFor(env: Env, id: string) {
  return env.DYNAMIC_ENDPOINTS.get(env.DYNAMIC_ENDPOINTS.idFromName(id));
}

// Checks the ID's signature before any Durable Object call, so guessed IDs
// cost one HMAC in the Worker and nothing more. Returns null if forged.
async function verifiedEndpoint(c: Context<AppEnv>) {
  const id = await verifyDynamicId(c.req.param("id")!, c.env.DYNAMIC_ID_SECRET);
  return id ? { id, stub: stubFor(c.env, id) } : null;
}

function publicView(c: Context<AppEnv>, id: string, stored: StoredEndpoint) {
  return {
    id,
    url: `${new URL(c.req.url).origin}/dynamic/${id}`,
    config: stored.config,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}

// An empty request body is treated as {} so `curl -X POST .../api/dynamic` works.
async function readJson(c: Context<AppEnv>): Promise<{ ok: true; value: unknown } | { ok: false }> {
  const text = await c.req.text();
  if (text.trim() === "") return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

async function tokenMatches(c: Context<AppEnv>, stored: StoredEndpoint): Promise<boolean> {
  const header = c.req.header("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  if (!match) return false;
  const encoder = new TextEncoder();
  const given = encoder.encode(await sha256Hex(match[1]));
  const expected = encoder.encode(stored.tokenHash);
  return given.byteLength === expected.byteLength && crypto.subtle.timingSafeEqual(given, expected);
}

// Loads the endpoint and checks the edit token. Returns a Response on failure.
async function authorize(c: Context<AppEnv>) {
  const endpoint = await verifiedEndpoint(c);
  const stored = endpoint && (await endpoint.stub.load());
  if (!endpoint || !stored) {
    return { error: c.json({ error: "dynamic endpoint not found" }, 404) } as const;
  }
  if (!(await tokenMatches(c, stored))) {
    c.header("WWW-Authenticate", 'Bearer realm="dynamic endpoint"');
    return { error: c.json({ error: "missing or invalid edit token" }, 401) } as const;
  }
  return { id: endpoint.id, stub: endpoint.stub, stored } as const;
}

dynamic.post("/api/dynamic", async (c) => {
  const json = await readJson(c);
  if (!json.ok) return c.json({ error: "request body must be valid JSON" }, 400);
  const parsed = parseDynamicConfig(json.value, DEFAULT_DYNAMIC_CONFIG);
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);

  const id = await createDynamicId(c.env.DYNAMIC_ID_SECRET);
  const token = randomToken();
  const now = new Date().toISOString();
  const stored: StoredEndpoint = {
    config: parsed.config,
    tokenHash: await sha256Hex(token),
    createdAt: now,
    updatedAt: now,
  };
  if (!(await stubFor(c.env, id).create(stored))) {
    // 80 random bits make this practically impossible.
    throw new Error(`ULID collision: ${id}`);
  }

  return c.json({ ...publicView(c, id, stored), token }, 201);
});

dynamic.get(`/api/dynamic/${ID}`, async (c) => {
  const auth = await authorize(c);
  if ("error" in auth) return auth.error;
  return c.json(publicView(c, auth.id, auth.stored));
});

// PUT replaces the whole config (omitted fields reset to defaults);
// PATCH changes only the fields given.
for (const method of ["PUT", "PATCH"] as const) {
  dynamic.on(method, `/api/dynamic/${ID}`, async (c) => {
    const auth = await authorize(c);
    if ("error" in auth) return auth.error;

    const json = await readJson(c);
    if (!json.ok) return c.json({ error: "request body must be valid JSON" }, 400);
    const base = method === "PUT" ? DEFAULT_DYNAMIC_CONFIG : auth.stored.config;
    const parsed = parseDynamicConfig(json.value, base);
    if (!parsed.ok) return c.json({ error: parsed.error }, 400);

    const stored: StoredEndpoint = { ...auth.stored, config: parsed.config, updatedAt: new Date().toISOString() };
    await auth.stub.save(stored);
    return c.json(publicView(c, auth.id, stored));
  });
}

dynamic.delete(`/api/dynamic/${ID}`, async (c) => {
  const auth = await authorize(c);
  if ("error" in auth) return auth.error;
  await auth.stub.destroy();
  return c.body(null, 204);
});

// ---- GUI pages ----

dynamic.get("/dynamic", (c) => c.html(renderDynamicIndexPage()));

// The edit token isn't sent here (it lives after the # in the edit link),
// so this only checks the endpoint exists; the page loads settings via the API.
dynamic.get(`/dynamic/edit/${ID}`, async (c) => {
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  const endpoint = await verifiedEndpoint(c);
  if (!endpoint || !(await endpoint.stub.load())) {
    return c.html(renderDynamicNotFoundPage(), 404);
  }
  return c.html(renderDynamicEditPage(endpoint.id, new URL(c.req.url).origin));
});

// Serves the configured response for any method, at the endpoint URL or
// any sub-path of it (so webhook senders that append paths still work).
const serve = async (c: Context<AppEnv>) => {
  const endpoint = await verifiedEndpoint(c);
  const config = endpoint && (await endpoint.stub.hit());
  if (!config) return c.notFound();

  if (config.delayMs > 0) await sleep(config.delayMs);

  const failed = config.failureRate > 0 && Math.random() < config.failureRate;
  if (failed) {
    return buildStatusResponse(config.failureStatus);
  }
  return buildStatusResponse(config.status, { body: config.body, headers: config.headers });
};

dynamic.all(`/dynamic/${ID}`, serve);
dynamic.all(`/dynamic/${ID}/*`, serve);

export default dynamic;
