// Secrets aren't in wrangler.jsonc, so `wrangler types` only sees them when a
// local .dev.vars exists (CI has none). Declaring them here keeps the
// typecheck working either way. Both interfaces need it: `Env` is what the
// app code uses, and `Cloudflare.Env` is what `cloudflare:test`'s `env` and
// the runtime's own types use. They're separate interfaces in the generated
// worker-configuration.d.ts, so declaring the field on one doesn't add it to the other.
interface SecretBindings {
  // HMAC key for signing dynamic endpoint IDs (see src/dynamicId.ts).
  DYNAMIC_ID_SECRET: string;
}

interface Env extends SecretBindings {}

declare namespace Cloudflare {
  interface Env extends SecretBindings {}
}
