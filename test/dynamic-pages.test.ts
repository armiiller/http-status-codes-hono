import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createDynamicId } from "../src/dynamicId";

const BASE = "https://example.com";

// Correctly signed, but never created.
const unknownId = () => createDynamicId(env.DYNAMIC_ID_SECRET);

async function create(): Promise<{ id: string; token: string }> {
  const response = await SELF.fetch(`${BASE}/api/dynamic`, { method: "POST" });
  return response.json();
}

describe("GET /dynamic", () => {
  it("renders the create page", async () => {
    const response = await SELF.fetch(`${BASE}/dynamic`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    const html = await response.text();
    expect(html).toContain("<title>Dynamic endpoints — statuscode.app</title>");
    expect(html).toContain('<link rel="canonical" href="https://statuscode.app/dynamic" />');
    expect(html).toContain('id="d-create"');
    expect(html).not.toContain('name="robots"');
  });

  it("is linked from the homepage", async () => {
    const html = await (await SELF.fetch(`${BASE}/`)).text();
    expect(html).toContain('<a href="/dynamic">Dynamic</a>');
  });
});

describe("GET /dynamic/edit/:id", () => {
  it("renders the editor for an existing endpoint without embedding any secret", async () => {
    const { id, token } = await create();
    const response = await SELF.fetch(`${BASE}/dynamic/edit/${id}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    const html = await response.text();
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).toContain(`${BASE}/dynamic/${id}`);
    expect(html).toContain('id="d-form"');
    expect(html).toContain('id="d-locked"');
    expect(html).not.toContain(token);
  });

  it("normalizes a lowercase id", async () => {
    const { id } = await create();
    const html = await (await SELF.fetch(`${BASE}/dynamic/edit/${id.toLowerCase()}`)).text();
    expect(html).toContain(`/dynamic/${id}`);
  });

  it("offers only statuses the API accepts (no 1xx)", async () => {
    const { id } = await create();
    const html = await (await SELF.fetch(`${BASE}/dynamic/edit/${id}`)).text();
    expect(html).toContain('<option value="503">');
    expect(html).not.toContain('<option value="100">');
  });

  it("returns a 404 page for an unknown endpoint", async () => {
    const response = await SELF.fetch(`${BASE}/dynamic/edit/${await unknownId()}`);
    expect(response.status).toBe(404);
    expect(await response.text()).toContain("Endpoint not found");
  });

  it("doesn't let the edit path shadow an endpoint's sub-paths", async () => {
    const { id } = await create();
    const response = await SELF.fetch(`${BASE}/dynamic/${id}/edit`);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("OK");
  });
});
