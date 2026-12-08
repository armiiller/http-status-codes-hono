import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createDynamicId } from "../src/dynamicId";

const BASE = "https://example.com";

// Correctly signed, but never created.
const unknownId = () => createDynamicId(env.DYNAMIC_ID_SECRET);

interface Created {
  id: string;
  url: string;
  token: string;
  config: Record<string, unknown>;
}

async function create(config?: unknown): Promise<Created> {
  const response = await SELF.fetch(`${BASE}/api/dynamic`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: config === undefined ? undefined : JSON.stringify(config),
  });
  expect(response.status).toBe(201);
  return response.json();
}

function api(id: string, method: string, token?: string, body?: unknown) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  return SELF.fetch(`${BASE}/api/dynamic/${id}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe("POST /api/dynamic", () => {
  it("creates an endpoint with defaults when the body is empty", async () => {
    const created = await create();
    expect(created.id).toMatch(/^[0-9A-HJKMNP-TV-Z]{36}$/);
    expect(created.url).toBe(`${BASE}/dynamic/${created.id}`);
    expect(created.token.length).toBeGreaterThan(20);
    expect(created.config).toEqual({
      status: 200,
      delayMs: 0,
      headers: {},
      body: null,
      failureRate: 0,
      failureStatus: 500,
    });

    const response = await SELF.fetch(created.url);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("OK");
  });

  it("serves the configured status, body, and headers for any method and sub-path", async () => {
    const { url } = await create({ status: 418, body: '{"brew":false}', headers: { "content-type": "application/json", "x-test": "yes" } });
    for (const method of ["GET", "POST", "PUT", "DELETE"]) {
      const response = await SELF.fetch(`${url}/hooks/stripe?x=1`, { method, body: method === "GET" ? undefined : "payload" });
      expect(response.status).toBe(418);
      expect(response.headers.get("content-type")).toBe("application/json");
      expect(response.headers.get("x-test")).toBe("yes");
      expect(await response.text()).toBe('{"brew":false}');
    }
  });

  it.each([
    [{ status: 100 }, "status must be an integer from 200 to 599"],
    [{ status: "500" }, "status must be an integer from 200 to 599"],
    [{ delayMs: 30_001 }, "delayMs must be an integer from 0 to 30000"],
    [{ failureRate: 1.5 }, "failureRate must be a number from 0 to 1"],
    [{ headers: { "bad header": "x" } }, "invalid header: bad header"],
    [{ nope: true }, "unknown field(s): nope"],
    [[], "config must be a JSON object"],
  ])("rejects invalid config %j", async (config, error) => {
    const response = await SELF.fetch(`${BASE}/api/dynamic`, { method: "POST", body: JSON.stringify(config) });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error });
  });

  it("rejects malformed JSON", async () => {
    const response = await SELF.fetch(`${BASE}/api/dynamic`, { method: "POST", body: "{" });
    expect(response.status).toBe(400);
  });
});

describe("signed ids", () => {
  it("rejects an id whose tag doesn't match, even for a real endpoint", async () => {
    const { id, token } = await create({ status: 503 });
    const last = id.endsWith("0") ? "1" : "0";
    const forged = id.slice(0, -1) + last;
    expect((await SELF.fetch(`${BASE}/dynamic/${forged}`)).status).toBe(404);
    expect((await api(forged, "GET", token)).status).toBe(404);
    expect((await SELF.fetch(`${BASE}/dynamic/edit/${forged}`)).status).toBe(404);
  });

  it("rejects a bare ULID without a tag", async () => {
    const { id } = await create({ status: 503 });
    expect((await SELF.fetch(`${BASE}/dynamic/${id.slice(0, 26)}`)).status).toBe(404);
  });

  it("verifies only tags made with the same secret", async () => {
    const { verifyDynamicId } = await import("../src/dynamicId");
    const id = await createDynamicId("secret-a");
    expect(await verifyDynamicId(id, "secret-a")).toBe(id);
    expect(await verifyDynamicId(id.toLowerCase(), "secret-a")).toBe(id);
    expect(await verifyDynamicId(id, "secret-b")).toBeNull();
  });
});

describe("/dynamic/:id", () => {
  it("returns 404 for an unknown id", async () => {
    const response = await SELF.fetch(`${BASE}/dynamic/${await unknownId()}`);
    expect(response.status).toBe(404);
  });

  it("accepts a lowercase id", async () => {
    const { id } = await create({ status: 503 });
    const response = await SELF.fetch(`${BASE}/dynamic/${id.toLowerCase()}`);
    expect(response.status).toBe(503);
  });

  it("drops the body for null-body statuses", async () => {
    const { url } = await create({ status: 204, body: "ignored" });
    const response = await SELF.fetch(url);
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
  });

  it("waits delayMs before responding", async () => {
    const { url } = await create({ delayMs: 200 });
    const start = Date.now();
    const response = await SELF.fetch(url);
    expect(response.status).toBe(200);
    expect(Date.now() - start).toBeGreaterThanOrEqual(190);
  });

  it("returns failureStatus when failureRate is 1", async () => {
    const { url } = await create({ status: 200, failureRate: 1, failureStatus: 502 });
    const response = await SELF.fetch(url);
    expect(response.status).toBe(502);
    expect(await response.text()).toBe("Bad Gateway");
  });
});

describe("managing an endpoint", () => {
  it("requires the edit token", async () => {
    const { id } = await create();
    expect((await api(id, "GET")).status).toBe(401);
    expect((await api(id, "GET", "wrong-token")).status).toBe(401);
    expect((await api(id, "PATCH", "wrong-token", { status: 500 })).status).toBe(401);
    expect((await api(id, "DELETE", "wrong-token")).status).toBe(401);
  });

  it("returns 404 for an unknown id", async () => {
    expect((await api(await unknownId(), "GET", "anything")).status).toBe(404);
  });

  it("GET returns the config without the token", async () => {
    const { id, token } = await create({ status: 201 });
    const response = await api(id, "GET", token);
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ id, config: { status: 201 } });
    expect(body).not.toHaveProperty("token");
    expect(body).not.toHaveProperty("tokenHash");
  });

  it("PATCH changes only the given fields and applies immediately", async () => {
    const { id, token, url } = await create({ status: 200, body: "hello" });
    const response = await api(id, "PATCH", token, { status: 500 });
    expect(response.status).toBe(200);
    expect(((await response.json()) as Created).config).toMatchObject({ status: 500, body: "hello" });

    const served = await SELF.fetch(url);
    expect(served.status).toBe(500);
    expect(await served.text()).toBe("hello");
  });

  it("PUT replaces the whole config", async () => {
    const { id, token, url } = await create({ status: 200, body: "hello" });
    const response = await api(id, "PUT", token, { status: 404 });
    expect(response.status).toBe(200);

    const served = await SELF.fetch(url);
    expect(served.status).toBe(404);
    expect(await served.text()).toBe("Not Found");
  });

  it("PATCH rejects invalid config without changing anything", async () => {
    const { id, token, url } = await create({ status: 201 });
    expect((await api(id, "PATCH", token, { status: 99 })).status).toBe(400);
    expect((await SELF.fetch(url)).status).toBe(201);
  });

  it("DELETE removes the endpoint", async () => {
    const { id, token, url } = await create();
    expect((await api(id, "DELETE", token)).status).toBe(204);
    expect((await SELF.fetch(url)).status).toBe(404);
    expect((await api(id, "GET", token)).status).toBe(404);
  });
});
