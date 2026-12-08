import { INFORMATIONAL_STATUSES, NULL_BODY_STATUSES, STATUS_TEXT } from "./statusCodes";

export interface StatusResponseOptions {
  // Defaults to the status code's reason phrase.
  body?: string | null;
  headers?: Record<string, string>;
}

// Builds a response for `code`, working around the Fetch API's limits:
// a final 1xx can't be sent (→ 501 with an explanation), and 204/205/304
// can't carry a body (→ body dropped).
export function buildStatusResponse(code: number, options: StatusResponseOptions = {}): Response {
  const text = STATUS_TEXT[code] ?? "";

  if (INFORMATIONAL_STATUSES.has(code)) {
    return new Response(
      `Cannot send a final ${code} ${text} response: the Fetch API only allows response statuses in the 200-599 range, so Cloudflare Workers cannot emit informational 1xx statuses as a final response.`,
      { status: 501 }
    );
  }

  const headers = new Headers(options.headers);

  if (NULL_BODY_STATUSES.has(code)) {
    return new Response(null, { status: code, headers });
  }

  return new Response(options.body ?? text, { status: code, headers });
}
