/**
 * Where an app may ask to be sent back to. Registration is open to the
 * internet, so this list is what stops a stranger registering an app that
 * hands the sign-in code to a site of their own. The hosted assistants'
 * addresses are from their documentation (checked 20 Dec 2026).
 */
const EXACT = new Set([
  'https://claude.ai/api/mcp/auth_callback',
  'https://claude.com/api/mcp/auth_callback',
  'https://chatgpt.com/connector_platform_oauth_redirect',
]);
const CHATGPT_PER_CONNECTOR = /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]{1,120}$/;
/** An app on the person's own computer (Claude Code): any port, as the port is picked at the time. */
const LOOPBACK = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?(\/[A-Za-z0-9_\-./]{0,100})?$/;

export const isLoopbackRedirect = (uri: string): boolean => LOOPBACK.test(uri);

export function redirectAllowed(uri: string, extra: readonly string[] = []): boolean {
  if (uri.length > 300 || uri.includes('#') || !URL.canParse(uri)) return false;
  return EXACT.has(uri) || extra.includes(uri) || CHATGPT_PER_CONNECTOR.test(uri) || LOOPBACK.test(uri);
}

const withoutPort = (uri: string): string => uri.replace(/^(http:\/\/(?:localhost|127\.0\.0\.1)):\d{1,5}/, '$1');

/** Exact match, except that a loopback address may use a different port from the one registered. */
export function redirectMatches(registered: readonly string[], uri: string): boolean {
  if (registered.includes(uri)) return true;
  if (!isLoopbackRedirect(uri)) return false;
  return registered.some((item) => isLoopbackRedirect(item) && withoutPort(item) === withoutPort(uri));
}

/** The host Ali is shown on the approval page: the one thing on it a stranger cannot choose freely. */
export const redirectHost = (uri: string): string => (isLoopbackRedirect(uri) ? 'this computer (localhost)' : new URL(uri).host);

/** The whole address without its query: for ChatGPT it ends in the connector's own id, which Ali can compare. */
export const redirectShown = (uri: string): string => (isLoopbackRedirect(uri) ? uri : `${new URL(uri).host}${new URL(uri).pathname}`);
