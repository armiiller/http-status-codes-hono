# HTTP Status Codes (Hono)

A service for generating HTTP codes, running on Cloudflare Workers via [Hono](https://hono.dev).

It's useful for testing monitoring services. Point your app at this service and append the status code you want to test, then make a request and it'll return that for you.

This is a Cloudflare Workers port of [armiiller/http-status-codes](https://github.com/armiiller/http-status-codes) (originally Go/Gin on Fly.io). Functionality is a 1:1 replica with two documented exceptions forced by the Fetch API spec that Workers implements — see [Platform differences](#platform-differences) below.

## Usage

- `GET/POST/.../ /:code` — returns that HTTP status with the standard reason phrase as the body, e.g. `/404` → `404 Not Found`.
- `?sleep=<ms>` — delays the response by `ms` milliseconds, clamped to `[0, 5000]`.
- `GET /` — renders the supported status code list.
- `ANY /echo` — returns a JSON summary of the request it received: method, path, query params, headers, and body (JSON-parsed if `content-type: application/json`, else raw text).
- `ANY /ip` — returns the connecting client's IP as plain text, read from the `CF-Connecting-IP` header Cloudflare sets on every request. Returns `500` if that header is missing.
- `ANY /dynamic/:id` (and any sub-path) — a user-created endpoint that returns whatever it's configured to. See below.

### Dynamic endpoints

Create an endpoint, point a monitor or webhook sender at its URL, then change its behavior without changing the URL.

**In the browser:** open [`/dynamic`](https://statuscode.app/dynamic) and click **Create endpoint**. You'll land on the editor at `/dynamic/edit/:id#token=…`, where you can change settings, send test requests, copy the edit link, or delete the endpoint. The token sits after the `#` so it's never sent to the server; the page saves it in `localStorage`, and `/dynamic` lists the endpoints created in that browser.

**With the API:**

```bash
curl -X POST https://statuscode.app/api/dynamic -d '{"status":200}'
# → 201 { "id": "01J…", "url": "https://statuscode.app/dynamic/01J…", "token": "…", "config": {…} }
```

The `token` is shown only once. Send it as `Authorization: Bearer <token>` to manage the endpoint:

- `GET /api/dynamic/:id` — read the config.
- `PATCH /api/dynamic/:id` — change only the given fields.
- `PUT /api/dynamic/:id` — replace the whole config (omitted fields reset to defaults).
- `DELETE /api/dynamic/:id` — delete the endpoint.

| Field | Default | Notes |
|---|---|---|
| `status` | `200` | 200–599 |
| `delayMs` | `0` | 0–30000 |
| `headers` | `{}` | Up to 50 response headers |
| `body` | `null` | String up to 64 KiB; `null` returns the reason phrase. Ignored for 204/205/304. |
| `failureRate` | `0` | 0–1: fraction of requests answered with `failureStatus` instead |
| `failureStatus` | `500` | 200–599 |

Each endpoint is a Durable Object (`DynamicEndpoint`), so changes apply to the next request in every region. Endpoints not served or edited for 30 days are deleted automatically.

**Signed IDs.** An endpoint ID is a ULID plus a 10-character HMAC tag made with the `DYNAMIC_ID_SECRET` Worker secret (36 characters in all). The Worker checks the tag before calling any Durable Object, so made-up IDs, like a bot trying random URLs, get a 404 from the Worker alone. Changing the secret makes every existing endpoint URL stop working.

## Development

```bash
npm install
echo "DYNAMIC_ID_SECRET=$(openssl rand -base64 32)" >> .dev.vars   # once; .dev.vars is gitignored
npm run css     # builds public/app.css from src/app.css via Tailwind
npm run dev      # wrangler dev
```

## Testing

```bash
npm test
```

Runs the Vitest suite against the actual Worker code inside the Workers runtime (via `@cloudflare/vitest-plugin`), covering every supported status code, the platform-limitation edge cases below, `/echo`, `/ip`, the `sleep` param, and the index page. Static asset routes (`/app.css`, `/favicon.ico` and the other icons, `/robots.txt`) aren't covered here since they're served by the Workers Static Assets platform layer in front of the Worker script, not by any code in this repo — they're verified manually via `wrangler dev`.

## Icons

The icons in `public/` (`favicon.ico`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`) are rendered from the SVG sources in `assets/icons/`. `icon.svg` is the main design; `icon-16.svg` is a pixel-by-pixel version used for the 16×16 entry in `favicon.ico`, because the vector version blurs at that size.

## Deploy

Set the ID-signing secret once per Worker before the first deploy (dynamic endpoints return 500 without it):

```bash
openssl rand -base64 32 | npx wrangler secret put DYNAMIC_ID_SECRET
```

```bash
npm run css
npm run deploy
```

## Platform differences

The Fetch API's `Response` constructor (which Workers implements per-spec) enforces two rules the original Go service didn't have to deal with:

- **1xx codes (`/100`, `/101`, `/102`, `/103`)** — a `Response` can't be constructed with a status below 200 at all, so a Worker can't emit a final informational status. These routes return `501 Not Implemented` with an explanatory body instead of 500ing.
- **Null-body statuses (`/204`, `/205`, `/304`)** — a `Response` with one of these statuses can't carry a body. These routes return the correct status code with an empty body instead of the reason phrase text.

Every other supported code (200–511, including edge cases like `306`, which has no defined reason phrase and returns an empty body by design — matching Go's `net/http.StatusText`) behaves identically to the original.
