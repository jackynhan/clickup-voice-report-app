export const CLICKUP_TOKEN_HEADER = 'x-clickup-token';

/**
 * Resolves the ClickUp API token for server-side API routes.
 * Prefers the active user's custom `X-ClickUp-Token` HTTP header when supplied,
 * falling back to server-side `CLICKUP_API_TOKEN` (or `CLICKUP_API_KEY`).
 *
 * Never log or echo the returned token in responses or error messages.
 */
export function resolveClickUpToken(req: Request): string | undefined {
  const headerToken = req.headers.get(CLICKUP_TOKEN_HEADER)?.trim();
  if (headerToken) return headerToken;

  const envToken =
    process.env.CLICKUP_API_TOKEN?.trim() ||
    process.env.CLICKUP_API_KEY?.trim();
  return envToken || undefined;
}
