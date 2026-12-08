import { CROCKFORD, ulid } from "./utils";

// A dynamic endpoint ID is a 26-char ULID followed by a 10-char tag:
// the first 50 bits of HMAC-SHA256(DYNAMIC_ID_SECRET, ulid), in Crockford
// base32. The Worker checks the tag before touching a Durable Object, so
// made-up IDs (e.g. a bot enumerating URLs) are rejected without a DO call.
// Rotating the secret invalidates every existing endpoint URL.
const ULID_LENGTH = 26;
const TAG_LENGTH = 10;
export const DYNAMIC_ID_LENGTH = ULID_LENGTH + TAG_LENGTH;

// Route pattern: case-insensitive, since IDs are normalized to uppercase.
export const DYNAMIC_ID_PATTERN = `[0-9A-HJKMNP-TV-Za-hjkmnp-tv-z]{${DYNAMIC_ID_LENGTH}}`;

let cachedKey: { secret: string; key: Promise<CryptoKey> } | undefined;

function hmacKey(secret: string | undefined): Promise<CryptoKey> {
  if (!secret) {
    throw new Error("DYNAMIC_ID_SECRET is not set. Add it to .dev.vars locally, or run `wrangler secret put DYNAMIC_ID_SECRET`.");
  }
  if (cachedKey?.secret !== secret) {
    const key = crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    cachedKey = { secret, key };
  }
  return cachedKey.key;
}

async function tagFor(ulidPart: string, secret: string | undefined): Promise<string> {
  const mac = new Uint8Array(
    await crypto.subtle.sign("HMAC", await hmacKey(secret), new TextEncoder().encode(ulidPart))
  );
  // Read 5 bits at a time from the start of the MAC.
  let tag = "";
  for (let i = 0; i < TAG_LENGTH; i++) {
    const bit = i * 5;
    const byte = bit >> 3;
    const pair = (mac[byte] << 8) | mac[byte + 1];
    tag += CROCKFORD[(pair >> (11 - (bit & 7))) & 31];
  }
  return tag;
}

export async function createDynamicId(secret: string | undefined): Promise<string> {
  const ulidPart = ulid();
  return ulidPart + (await tagFor(ulidPart, secret));
}

// Returns the normalized (uppercase) ID if its tag is valid, else null.
export async function verifyDynamicId(id: string, secret: string | undefined): Promise<string | null> {
  const normalized = id.toUpperCase();
  if (normalized.length !== DYNAMIC_ID_LENGTH) return null;
  const ulidPart = normalized.slice(0, ULID_LENGTH);
  const given = new TextEncoder().encode(normalized.slice(ULID_LENGTH));
  const expected = new TextEncoder().encode(await tagFor(ulidPart, secret));
  return crypto.subtle.timingSafeEqual(given, expected) ? normalized : null;
}
