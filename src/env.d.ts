// Secrets aren't in wrangler.jsonc, so `wrangler types` only sees them when a
// local .dev.vars exists. Declaring them here keeps CI typechecks working.
interface Env {
  // HMAC key for signing dynamic endpoint IDs (see src/dynamicId.ts).
  DYNAMIC_ID_SECRET: string;
}
